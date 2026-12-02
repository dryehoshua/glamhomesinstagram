import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
export const PHOTO_CATEGORIES=['all','exterior','pool','bedroom','bathroom','kitchen_dining','living_room','sports','entertainment'];
export function safeImage(value){try{const u=new URL(value);return u.protocol==='https:'&&['assets.guesty.com','guesty-listing-images.s3.amazonaws.com'].includes(u.hostname)&&!u.username&&!u.password?u.href:null;}catch{return null;}}
export function optimizedImage(value){const safe=safeImage(value);if(!safe)return null;const u=new URL(safe);if(!/^\/image\/upload\/(?:v\d+\/|listing_images_s3\/)/.test(u.pathname))return safe;u.pathname=u.pathname.replace('/image/upload/','/image/upload/w_1080,c_limit,q_auto:good,f_jpg/');return u.href;}
export function jpegDimensions(bytes){
 if(bytes[0]!==255||bytes[1]!==216)return {};
 for(let i=2;i+8<bytes.length;){if(bytes[i]!==255)break;const marker=bytes[i+1],length=bytes.readUInt16BE(i+2);if([0xc0,0xc1,0xc2].includes(marker))return {height:bytes.readUInt16BE(i+5),width:bytes.readUInt16BE(i+7)};if(length<2)break;i+=2+length;}return {};
}
export class PhotoLibrary{
 constructor(path=':memory:'){
  this.db=new DatabaseSync(path);this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
   CREATE TABLE IF NOT EXISTS photos(id TEXT PRIMARY KEY,listing_id TEXT NOT NULL,original_url TEXT NOT NULL,optimized_url TEXT,local_path TEXT,category TEXT NOT NULL DEFAULT 'unclassified',confidence REAL NOT NULL DEFAULT 0,review_status TEXT NOT NULL DEFAULT 'pending',position INTEGER NOT NULL,bytes INTEGER,width INTEGER,height INTEGER,checksum TEXT,active INTEGER NOT NULL DEFAULT 1,synced_at TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS photo_listing ON photos(listing_id,active,position);
   CREATE TABLE IF NOT EXISTS media_attachments(account_id TEXT NOT NULL,asset_id TEXT NOT NULL,attachment_id TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(account_id,asset_id));`);
 }
 sync(rows){
  this.db.exec('BEGIN IMMEDIATE');try{
   this.db.exec('UPDATE photos SET active=0');
   const stmt=this.db.prepare(`INSERT INTO photos(id,listing_id,original_url,position,synced_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET active=1,position=excluded.position,synced_at=excluded.synced_at`);
   for(const row of rows){const seen=new Set();for(const [i,p] of JSON.parse(row.photos_json||'[]').entries()){
    const url=safeImage(p.original);if(!url||seen.has(url))continue;seen.add(url);
    const id=createHash('sha256').update(row.listing_id+'\n'+url).digest('hex');stmt.run(id,row.listing_id,url,i,new Date().toISOString());
   }}this.db.exec('COMMIT');
  }catch(e){this.db.exec('ROLLBACK');throw e;}
 }
 update(id,fields){const allowed=['optimized_url','local_path','category','confidence','review_status','bytes','width','height','checksum'];const keys=Object.keys(fields);if(keys.some(k=>!allowed.includes(k)))throw Error('Invalid photo metadata');this.db.prepare(`UPDATE photos SET ${keys.map(k=>k+'=?').join(',')} WHERE id=?`).run(...keys.map(k=>fields[k]),id);}
 hero(id){return this.db.prepare('SELECT * FROM photos WHERE listing_id=? AND active=1 AND optimized_url IS NOT NULL ORDER BY position LIMIT 1').get(id);}
 select(listingId,{category='all',exclude=[],count=5}={}){
  if(!PHOTO_CATEGORIES.includes(category))throw Error('Invalid photo category');
  const available=this.db.prepare('SELECT * FROM photos WHERE listing_id=? AND active=1 AND optimized_url IS NOT NULL ORDER BY position').all(listingId).filter(p=>!exclude.includes(p.id)&&(category==='all'||p.category===category&&p.review_status==='classified'));
  const selected=[],used=new Set();
  if(category==='all'){for(const p of available){if(!used.has(p.category)&&p.review_status==='classified'){selected.push(p);used.add(p.category);if(selected.length>=count)break;}}}
  for(const p of available){if(selected.length>=count)break;if(!selected.some(x=>x.id===p.id))selected.push(p);}
  return {photos:selected,remaining:available.length-selected.length};
 }
 attachment(account,id){return this.db.prepare('SELECT attachment_id FROM media_attachments WHERE account_id=? AND asset_id=?').get(account,id)?.attachment_id;}
 rememberAttachment(account,id,value){if(!/^\d+$/.test(String(value)))throw Error('Invalid media ID');this.db.prepare('INSERT OR REPLACE INTO media_attachments VALUES(?,?,?,?)').run(account,id,String(value),new Date().toISOString());}
 close(){this.db.close();}
}
