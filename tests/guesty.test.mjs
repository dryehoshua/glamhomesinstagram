import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GuestyClient } from '../lib/guesty.mjs';
import { Catalog } from '../lib/catalog.mjs';

test('token is cached across clients with private permissions and no repeated exchange', async () => {
  const dir = await mkdtemp(join(tmpdir(),'glam-guesty-'));
  let calls = 0;
  const options = { clientId:'test-id', clientSecret:'test-secret', cachePath:join(dir,'token.json'),
    fetchImpl:async () => { calls++; return Response.json({access_token:'mock-token',expires_in:86400}); } };
  try {
    const c = new GuestyClient(options);
    assert.deepEqual(await Promise.all([c.token(),c.token()]),['mock-token','mock-token']);
    assert.equal(await new GuestyClient(options).token(),'mock-token');
    assert.equal(calls,1);
    assert.equal((await stat(options.cachePath)).mode & 0o777,0o600);
    assert.ok(!(await readFile(options.cachePath,'utf8')).includes('test-secret'));
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('pagination loads all pages and rejects duplicate IDs',async () => {
  const c=new GuestyClient();
  const rows=Array.from({length:100},(_,i)=>({_id:i.toString(16).padStart(24,'0')}));
  const offsets=[];
  c.get=async (_,params)=>{offsets.push(params.skip);return {results:params.skip===0 ? rows : [{_id:'f'.repeat(24)}]};};
  assert.equal((await c.listings()).length,101);
  assert.deepEqual(offsets,[0,100]);
  c.get=async ()=>({results:rows});
  await assert.rejects(c.listings(),/inconsistente/);
});

test('only catalog endpoints allowed and provider bodies are not exposed',async () => {
  const c=new GuestyClient({fetchImpl:async ()=>new Response('sensitive provider body',{status:401})});
  c.token=async ()=>'mock-token';
  await assert.rejects(c.get('/reservations'),/fuera del alcance/);
  await assert.rejects(c.get('/listings'),error=>error.message==='Guesty HTTP 401.' && !error.message.includes('sensitive'));
});

test('live sync enriches known public rows without claiming current publication',()=>{
  const db=new Catalog();
  const id='a'.repeat(24);
  try {
    db.importLegacy({source:'https://theglamhomes.guestybookings.com/en/properties',generated_at:'2026-05-20T00:00:00Z',public_listing_count:1,
      rows:[{listing_id:id,title:'Old',active_public:1,public_url_en:`https://theglamhomes.guestybookings.com/en/properties/${id}`}]});
    db.syncGuesty([{_id:id,title:'Current',active:true,amenities:['Pool'],publicDescription:{summary:'Public',access:'Private access text'},
      privateDescription:{doorCode:'private'},address:{city:'Miami',full:'Private address'}}]);
    assert.equal(db.get(id).title,'Current');
    assert.equal(db.get(id).public_verified_at,null);
    const persisted=db.db.prepare('SELECT public_data_json FROM guesty_inventory').get().public_data_json;
    assert.ok(!persisted.includes('Private'));
    assert.ok(!persisted.includes('doorCode'));
    assert.throws(()=>db.syncGuesty([{_id:id},{_id:id}]),/duplicado/);
    assert.equal(db.status().guestyInventory.records,1);
    assert.equal(db.get(id).title,'Current');
  }finally{db.close();}
});
