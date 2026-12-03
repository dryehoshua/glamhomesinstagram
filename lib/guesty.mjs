import { readFile, writeFile, mkdir, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import {validateStay} from './catalog.mjs';
import {publicQuote} from './quotes.mjs';
import {minimumStay} from './stay-policy.mjs';
import {extractSafeHouseRules,CHECKIN_FIELD_ID} from './safe-house-rules.mjs';

const API = 'https://open-api.guesty.com/v1';
const TOKEN = 'https://open-api.guesty.com/oauth2/token';
export const CATALOG_FIELDS = '_id title nickname active listed accommodates bedrooms bathrooms beds propertyType address.city address.state address.country publicDescription.summary publicDescription.space publicDescription.neighborhood publicDescription.houseRules publicDescription.notes amenities pictures';

export class GuestyClient {
  constructor({ clientId = process.env.GUESTY_CLIENT_ID, clientSecret = process.env.GUESTY_CLIENT_SECRET,
    cachePath = new URL('../.cache/guesty-token.json', import.meta.url), fetchImpl = fetch } = {}) {
    this.clientId = clientId; this.clientSecret = clientSecret;
    this.cachePath = cachePath; this.fetch = fetchImpl; this.pendingToken = null;
    this.quoteCache=new Map();
    this.safeRulesCache=new Map();
  }
  async token() {
    if (!this.clientId || !this.clientSecret) throw new Error('Faltan credenciales de Guesty en .env.');
    if (this.pendingToken) return this.pendingToken;
    this.pendingToken = this.obtainToken();
    try { return await this.pendingToken; } finally { this.pendingToken = null; }
  }
  async obtainToken() {
    const clientHash = createHash('sha256').update(this.clientId).digest('hex');
    const cacheFile = this.cachePath instanceof URL ? (await import('node:url')).fileURLToPath(this.cachePath) : this.cachePath;
    await mkdir(dirname(cacheFile), { recursive: true, mode: 0o700 });
    const readCache = async () => {
      try {
        const data = JSON.parse(await readFile(cacheFile, 'utf8'));
        return data.clientHash === clientHash && typeof data.access_token === 'string'
          && data.expires_at > Date.now() + 300000 ? data.access_token : null;
      } catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return null; throw error; }
    };
    const cached = await readCache();
    if (cached) return cached;
    const lock = cacheFile + '.lock';
    try { await mkdir(lock, { mode: 0o700 }); }
    catch (error) {
      if (error.code === 'EEXIST') throw new Error('Otra operación renueva el token Guesty; vuelve a intentar después.');
      throw error;
    }
    try {
      const newer = await readCache();
      if (newer) return newer;
      const response = await this.fetch(TOKEN, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'open-api',
          client_id: this.clientId, client_secret: this.clientSecret }),
      }).catch(() => { throw new Error('No se pudo conectar al servicio de autenticación Guesty.'); });
      if (!response.ok) throw new Error(`Autenticación Guesty HTTP ${response.status}; no se reintenta para proteger la cuota de tokens.`);
      const data = await response.json();
      if (typeof data.access_token !== 'string' || !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
        throw new Error('Guesty devolvió un token inválido.');
      }
      const tmp = cacheFile + '.tmp';
      await writeFile(tmp, JSON.stringify({ clientHash, access_token: data.access_token,
        expires_at: Date.now() + data.expires_in * 1000 }), { mode: 0o600 });
      await rename(tmp, cacheFile);
      return data.access_token;
    } finally { await rm(lock, { recursive: true, force: true }); }
  }
  async get(path, params = {}) {
    if (!/^\/listings(?:\/[a-f0-9]{24})?$/.test(path)
      && !/^\/availability-pricing\/api\/calendar\/listings\/minified\/[a-f0-9]{24}$/.test(path)) {
      throw new Error('Endpoint fuera del alcance comercial autorizado.');
    }
    const url = new URL(API + path);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    const token = await this.token();
    const response = await this.fetch(url, { method: 'GET', redirect: 'error',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(30000),
    }).catch(() => { throw new Error('No se pudo conectar a Guesty.'); });
    if (!response.ok) {
      const error = new Error(`Guesty HTTP ${response.status}.`);
      error.status = response.status;
      error.retryAfter = response.headers.get('retry-after');
      throw error;
    }
    return response.json();
  }
  async listings(params = {}) {
    const records = []; const ids = new Set();
    for (let skip = 0; skip < 100000; skip += 100) {
      const page = await this.get('/listings', { ...params, fields: CATALOG_FIELDS, sort: '_id', limit: 100, skip });
      if (!Array.isArray(page.results)) throw new Error('Guesty no devolvió una página de propiedades válida.');
      for (const row of page.results) {
        if (!/^[a-f0-9]{24}$/.test(row._id) || ids.has(row._id)) throw new Error('Inventario inconsistente; repetir sincronización completa.');
        ids.add(row._id); records.push(row);
      }
      if (page.results.length < 100) return records;
      await new Promise(resolve => setTimeout(resolve, 600));
    }
    throw new Error('Sincronización superó el límite de páginas; no se aplica parcialmente.');
  }
  async quote(stay){
    validateStay(stay);if(!/^[a-f0-9]{24}$/.test(stay.listingId))throw Error('Invalid quote listing');
    if(minimumStay(stay)?.eligible===false)throw Error('Company minimum stay not met');
    const key=JSON.stringify([stay.listingId,stay.checkIn,stay.checkOut,stay.guests]);
    const cached=this.quoteCache.get(key);if(cached&&Date.now()-cached.at<300000&&Date.parse(cached.value?.expiresAt)>Date.now())return cached.value;
    const response=await this.fetch(API+'/quotes?applyGuestFacingMerges=true',{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+await this.token(),'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({listingId:stay.listingId,checkInDateLocalized:stay.checkIn,checkOutDateLocalized:stay.checkOut,guestsCount:stay.guests,source:'manual',ignoreCalendar:false,ignoreTerms:false,ignoreBlocks:false})});
    if(!response.ok){const error=Error('Guesty quote HTTP '+response.status);error.status=response.status;throw error;}
    const value=publicQuote(await response.json(),stay);if(value){this.quoteCache.set(key,{at:Date.now(),value});if(this.quoteCache.size>500)this.quoteCache.delete(this.quoteCache.keys().next().value);}return value;
  }
  async safeHouseRules(listingId){
    if(!/^[a-f0-9]{24}$/.test(listingId))throw Error('Invalid listing ID');
    const cached=this.safeRulesCache.get(listingId);if(cached&&Date.now()-cached.at<300000)return cached.facts;
    const data=await this.get('/listings/'+listingId,{fields:'customFields'});
    const raw=data.customFields?.find(f=>f.fieldId===CHECKIN_FIELD_ID)?.value;
    const facts=extractSafeHouseRules(raw);this.safeRulesCache.set(listingId,{at:Date.now(),facts});return facts;
  }
}
