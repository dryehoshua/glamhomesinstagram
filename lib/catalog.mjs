// Adapted from dryehoshua/glamhomes, commit 43545ea; see Technical knowledge.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const BOOKING_ORIGIN = 'https://theglamhomes.guestybookings.com';

export function validateStay({ checkIn, checkOut, guests }) {
  for (const value of [checkIn, checkOut]) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)
      || !Number.isFinite(Date.parse(value))
      || new Date(value).toISOString().slice(0, 10) !== value) {
      throw new Error('Las fechas deben ser reales y tener formato YYYY-MM-DD.');
    }
  }
  if (checkOut <= checkIn) throw new Error('La salida debe ser posterior a la llegada.');
  if (!Number.isSafeInteger(guests) || guests < 1) throw new Error('Huéspedes debe ser un entero positivo.');
  return { checkIn, checkOut, guests };
}

export function validatePropertyURL(value, listingId) {
  if (!/^[a-f\d]{24}$/.test(listingId)) throw new Error('ID de propiedad inválido.');
  const url = new URL(value);
  if (url.origin !== BOOKING_ORIGIN || url.username || url.password
    || !['/en/properties/', '/es/properties/'].some(prefix => url.pathname === prefix + listingId)) {
    throw new Error('El enlace no pertenece a esta propiedad del sitio Glam Homes.');
  }
  // Keep a permanent property path, never carry session tokens from old exports.
  url.search = '';
  url.hash = '';
  return url;
}

export function buildBookingLink(property, stay, language = 'es') {
  validateStay(stay);
  if (!['es', 'en'].includes(language)) throw new Error('Idioma inválido.');
  if (property.accommodates != null && stay.guests > property.accommodates) {
    throw new Error('El grupo supera la capacidad registrada.');
  }
  const url = validatePropertyURL(property.public_url, property.listing_id);
  url.pathname = `/${language}/properties/${property.listing_id}`;
  url.searchParams.set('checkIn', stay.checkIn);
  url.searchParams.set('checkOut', stay.checkOut);
  url.searchParams.set('minOccupancy', String(stay.guests));
  return url.href;
}

const numeric = value => value === '' || value == null ? null
  : Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;

export class Catalog {
  constructor(path = ':memory:') {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA foreign_keys=ON;
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS properties (
        listing_id TEXT PRIMARY KEY,
        title TEXT NOT NULL, city TEXT, state TEXT, country TEXT,
        accommodates REAL, bedrooms REAL, bathrooms REAL, beds REAL,
        property_type TEXT, image_url TEXT, public_url TEXT NOT NULL,
        public_at_snapshot INTEGER NOT NULL,
        source_generated_at TEXT NOT NULL,
        imported_at TEXT NOT NULL,
        public_verified_at TEXT,
        description_json TEXT,
        amenities_json TEXT,
        photos_json TEXT,
        details_synced_at TEXT,
        physical_property_id TEXT
      );
      CREATE TABLE IF NOT EXISTS catalog_imports (
        id INTEGER PRIMARY KEY, source TEXT NOT NULL,
        source_generated_at TEXT NOT NULL, imported_at TEXT NOT NULL,
        count INTEGER NOT NULL, kind TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS guesty_inventory (
        listing_id TEXT PRIMARY KEY, title TEXT, active INTEGER, listed INTEGER,
        public_data_json TEXT NOT NULL, synced_at TEXT NOT NULL, present_in_latest_sync INTEGER NOT NULL
      );
    `);
  }

  importLegacy(snapshot) {
    if (!Array.isArray(snapshot.rows) || !snapshot.rows.length
      || snapshot.public_listing_count !== snapshot.rows.length
      || !Number.isFinite(Date.parse(snapshot.generated_at))) {
      throw new Error('Export incompleto o sin fecha de origen válida.');
    }
    const source = new URL(snapshot.source);
    if (source.origin !== BOOKING_ORIGIN) throw new Error('Origen de catálogo inválido.');
    const seen = new Set();
    const importedAt = new Date().toISOString();
    const records = snapshot.rows.map(row => {
      const url = validatePropertyURL(row.public_url_en, row.listing_id);
      if (seen.has(row.listing_id)) throw new Error('El export contiene IDs duplicados.');
      seen.add(row.listing_id);
      if (typeof row.title !== 'string' || !row.title.trim()) throw new Error('Propiedad sin título.');
      return [row.listing_id, row.title, row.city || '', row.state || '', row.country || '',
        numeric(row.accommodates), numeric(row.bedrooms), numeric(row.bathrooms), numeric(row.beds),
        row.property_type || '', row.image_url || '', url.href, row.active_public === 1 ? 1 : 0,
        snapshot.generated_at, importedAt];
    });
    // Historical imports cannot promote listings to currently verified or overwrite live details.
    const insert = this.db.prepare(`INSERT INTO properties (
      listing_id,title,city,state,country,accommodates,bedrooms,bathrooms,beds,
      property_type,image_url,public_url,public_at_snapshot,source_generated_at,imported_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(listing_id) DO NOTHING`);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      let added = 0;
      for (const record of records) added += Number(insert.run(...record).changes);
      this.db.prepare(`INSERT INTO catalog_imports
        (source,source_generated_at,imported_at,count,kind) VALUES (?,?,?,?,?)`)
        .run(snapshot.source, snapshot.generated_at, importedAt, records.length, 'historical_seed');
      this.db.exec('COMMIT');
      return { added, sourceCount: records.length, sourceGeneratedAt: snapshot.generated_at };
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }

  search({ query = '', guests = 1, bedrooms = 0, limit = 5 } = {}) {
    if (!Number.isSafeInteger(guests) || guests < 1 || !Number.isSafeInteger(bedrooms) || bedrooms < 0
      || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Filtros inválidos.');
    // Returns catalog candidates only, never a promise of availability or public membership today.
    return this.db.prepare(`SELECT * FROM properties
      WHERE public_at_snapshot=1 AND accommodates>=? AND bedrooms>=?
        AND instr(lower(title || ' ' || city), lower(?)) > 0
      ORDER BY title COLLATE NOCASE LIMIT ?`).all(guests, bedrooms, query, limit)
      .map(row => ({ ...row, availability: 'not_checked', publication: row.public_verified_at ? 'check_freshness' : 'historical_only' }));
  }

  get(id) { return this.db.prepare('SELECT * FROM properties WHERE listing_id=?').get(id); }

  // Only a complete, independently observed public-site snapshot may set membership.
  importPublicAudit(snapshot) {
    if (!Array.isArray(snapshot.rows) || !snapshot.rows.length || snapshot.rows.length !== snapshot.count
      || !Number.isFinite(Date.parse(snapshot.verifiedAt)) || Date.parse(snapshot.verifiedAt) > Date.now()
      || Date.now() - Date.parse(snapshot.verifiedAt) > 86400000
      || new URL(snapshot.source).origin !== BOOKING_ORIGIN) throw new Error('Auditoría pública incompleta o caducada.');
    const seen = new Set();
    const records = snapshot.rows.map(row => {
      const id = new URL(row.url).pathname.split('/').at(-1);
      const url = validatePropertyURL(row.url,id);
      if (!row.title?.trim() || seen.has(id)) throw new Error('Auditoría con título vacío o ID duplicado.');
      seen.add(id);
      return {id, title:row.title, url:url.href};
    });
    const insert = this.db.prepare(`INSERT INTO properties(listing_id,title,public_url,public_at_snapshot,source_generated_at,imported_at,public_verified_at)
      VALUES (?,?,?,1,?,?,?) ON CONFLICT(listing_id) DO UPDATE SET title=excluded.title,public_url=excluded.public_url,
      public_at_snapshot=1,public_verified_at=excluded.public_verified_at`);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec('UPDATE properties SET public_at_snapshot=0,public_verified_at=NULL');
      for (const p of records) insert.run(p.id,p.title,p.url,snapshot.verifiedAt,new Date().toISOString(),snapshot.verifiedAt);
      this.db.prepare('INSERT INTO catalog_imports(source,source_generated_at,imported_at,count,kind) VALUES (?,?,?,?,?)')
        .run(snapshot.source,snapshot.verifiedAt,new Date().toISOString(),records.length,snapshot.evidenceKind==='public_sitemap_revalidation'?'public_sitemap_revalidation':'public_site_browser_audit');
      this.db.exec('COMMIT');
    } catch(error) { this.db.exec('ROLLBACK'); throw error; }
    return {published:records.length,verifiedAt:snapshot.verifiedAt};
  }

  published() {
    const rows = this.db.prepare('SELECT * FROM properties WHERE public_at_snapshot=1 AND public_verified_at IS NOT NULL').all();
    if (!rows.length || rows.some(p => Date.now()-Date.parse(p.public_verified_at)>86400000)) {
      throw new Error('Se debe renovar la verificación del catálogo público antes de recomendar propiedades.');
    }
    return rows;
  }

  syncGuesty(rows) {
    if (!Array.isArray(rows) || !rows.length) throw new Error('Inventario vacío; sincronización cancelada.');
    const now = new Date().toISOString();
    const ids = new Set();
    const normalized = rows.map(row => {
      if (!/^[a-f0-9]{24}$/.test(row._id) || ids.has(row._id)) throw new Error('ID inválido o duplicado en Guesty.');
      ids.add(row._id);
      // Explicit public-data projection: never persist entire unfiltered API records.
      return {
        _id: row._id, title: row.title || '', active: typeof row.active === 'boolean' ? row.active : null,
        listed: typeof row.listed === 'boolean' ? row.listed : null,
        accommodates: numeric(row.accommodates), bedrooms: numeric(row.bedrooms), bathrooms: numeric(row.bathrooms), beds: numeric(row.beds),
        propertyType: row.propertyType || '',
        address: { city: row.address?.city || '', state: row.address?.state || '', country: row.address?.country || '' },
        publicDescription: Object.fromEntries(['summary','space','neighborhood','houseRules','notes'].filter(k => typeof row.publicDescription?.[k] === 'string').map(k => [k, row.publicDescription[k]])),
        amenities: Array.isArray(row.amenities) ? row.amenities.filter(v => typeof v === 'string') : null,
        pictures: Array.isArray(row.pictures) ? row.pictures.map(p => ({ original: p.original, thumbnail: p.thumbnail, caption: p.caption })) : null,
      };
    });
    const upsert = this.db.prepare(`INSERT INTO guesty_inventory VALUES (?,?,?,?,?,?,1)
      ON CONFLICT(listing_id) DO UPDATE SET title=excluded.title, active=excluded.active,
      listed=excluded.listed, public_data_json=excluded.public_data_json, synced_at=excluded.synced_at, present_in_latest_sync=1`);
    const enrich = this.db.prepare(`UPDATE properties SET title=?,city=?,state=?,country=?,
      accommodates=?,bedrooms=?,bathrooms=?,beds=?,property_type=?,description_json=?,amenities_json=?,photos_json=?,details_synced_at=?
      WHERE listing_id=?`);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec('UPDATE guesty_inventory SET present_in_latest_sync=0');
      let enriched = 0;
      for (const p of normalized) {
        upsert.run(p._id, p.title, p.active == null ? null : Number(p.active), p.listed == null ? null : Number(p.listed), JSON.stringify(p), now);
        enriched += Number(enrich.run(p.title,p.address.city,p.address.state,p.address.country,
          p.accommodates,p.bedrooms,p.bathrooms,p.beds,p.propertyType,
          Object.keys(p.publicDescription).length ? JSON.stringify(p.publicDescription) : null,
          p.amenities == null ? null : JSON.stringify(p.amenities), p.pictures == null ? null : JSON.stringify(p.pictures),now,p._id).changes);
      }
      this.db.prepare(`INSERT INTO catalog_imports(source,source_generated_at,imported_at,count,kind) VALUES (?,?,?,?,?)`)
        .run('https://open-api.guesty.com/v1/listings',now,now,rows.length,'live_guesty_inventory');
      this.db.exec('COMMIT');
      return { accountListings: rows.length, historicalPublicRowsEnriched: enriched, syncedAt: now,
        publicMembership: 'not_verified_by_open_api_listed_flag' };
    } catch(error) { this.db.exec('ROLLBACK'); throw error; }
  }

  status() {
    return {
      ...this.db.prepare(`SELECT count(*) AS records,
        count(public_verified_at) AS public_membership_verified,
        count(details_synced_at) AS details_synced,
        min(source_generated_at) AS oldest_source FROM properties`).get(),
      integrity: this.db.prepare('PRAGMA integrity_check').get().integrity_check,
      guestyInventory: this.db.prepare('SELECT count(*) AS records,max(synced_at) AS last_sync FROM guesty_inventory WHERE present_in_latest_sync=1').get(),
    };
  }
  close() { this.db.close(); }
}
