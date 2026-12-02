import {writeFile,mkdir} from 'node:fs/promises';
import {Catalog,BOOKING_ORIGIN,validatePropertyURL} from '../lib/catalog.mjs';
import {GuestyClient} from '../lib/guesty.mjs';
import {fileURLToPath} from 'node:url';
process.umask(0o077);
const catalog=new Catalog(fileURLToPath(new URL('../data/glam-homes-catalog.sqlite',import.meta.url)));
async function get(url){const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)});if(!r.ok)throw new Error('Public site HTTP '+r.status);return r.text();}
try{
 const visited=new Set(),propertyUrls=new Set();
 async function sitemap(url){
   if(visited.has(url))return;if(new URL(url).origin!==BOOKING_ORIGIN||visited.size>=10)throw new Error('Unexpected sitemap');visited.add(url);
   const xml=await get(url);const locs=[...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].map(m=>m[1].replaceAll('&amp;','&'));
   if(!locs.length||locs.length>1000)throw new Error('Incomplete sitemap');
   if(xml.includes('<sitemapindex')){for(const loc of locs)await sitemap(loc);return;}
   if(!xml.includes('<urlset'))throw new Error('Invalid sitemap document');
   for(const loc of locs){const u=new URL(loc);if(u.origin!==BOOKING_ORIGIN)throw new Error('Unexpected property origin');if(/^\/en\/properties\/[a-f0-9]{24}$/.test(u.pathname))propertyUrls.add(u.href);}
 }
 await sitemap(BOOKING_ORIGIN+'/sitemap.xml');
 if(!propertyUrls.size)throw new Error('Empty public sitemap');
 const inventory=await new GuestyClient().listings();
 const inventoryById=new Map(inventory.map(p=>[p._id,p]));
 const approved=[...propertyUrls].map(url=>({listing_id:url.split('/').at(-1),public_url:url}));
 const rows=[],excluded=[];let cursor=0;
 async function validate(){while(cursor<approved.length){const p=approved[cursor++];const url=validatePropertyURL(p.public_url,p.listing_id).href;if(!propertyUrls.has(url))continue;
   const html=await get(url);const title=html.match(/<title>([^<]+)<\/title>/i)?.[1];
   if(!title||!title.includes(' | GLAM HOMES')||/not found|page unavailable/i.test(title)){excluded.push({listingId:p.listing_id,title:title||null,reason:'Public property content not confirmed'});continue;}
   const listing=inventoryById.get(p.listing_id);if(!listing)throw new Error('Published property missing from Guesty inventory');
   rows.push({title:listing.title||title.split(' | GLAM HOMES')[0],url});
 }}
 await Promise.all([validate(),validate(),validate()]);
 if(!rows.length)throw new Error('No approved properties could be revalidated');
 // Fetch details before publishing the refreshed snapshot; failure retains last verified data.
 const ids=new Set(inventory.map(p=>p._id));if(rows.some(p=>!ids.has(p.url.split('/').at(-1))))throw new Error('Published property missing from Guesty inventory');
 const snapshot={source:BOOKING_ORIGIN+'/sitemap.xml',verifiedAt:new Date().toISOString(),count:rows.length,rows,evidenceKind:'public_sitemap_revalidation'};
 catalog.importPublicAudit(snapshot);catalog.syncGuesty(inventory);
 await mkdir(new URL('../data/',import.meta.url),{recursive:true});await writeFile(new URL('../data/public-revalidation.json',import.meta.url),JSON.stringify({...snapshot,sitemapCount:propertyUrls.size,excluded,scope:'All public sitemap listings independently checked against live public pages and Guesty inventory'},null,2));
 console.log(JSON.stringify({at:snapshot.verifiedAt,revalidated:rows.length,sitemapCount:propertyUrls.size,inventory:inventory.length,excluded}));
}catch(e){console.error(JSON.stringify({at:new Date().toISOString(),error:e.message}));process.exitCode=1;}finally{catalog.close();}
