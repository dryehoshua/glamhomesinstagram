import test from 'node:test';
import assert from 'node:assert/strict';
import {propertyHighlights,rankProperties,matchPropertyNames,matchesAmenity,propertyDataWarnings} from '../lib/property-ranking.mjs';
import {Catalog} from '../lib/catalog.mjs';
import {ConciergeTools} from '../lib/concierge-tools.mjs';
const id=n=>String(n).padStart(24,'a');
test('editorial highlights distinguish pool table, hot water and nearby golf from actual amenities',()=>{
 const p={title:'Quiet Villa',amenities_json:JSON.stringify(['Pool table','Hot water','Golf - Optional'])};
 assert.deepEqual(propertyHighlights(p),[]);
 assert.equal(matchesAmenity(p,'pool'),false);
 const pool={...p,title:'Pool villa',listing_id:id(1),amenities_json:'["Private pool"]'};
 const water={...p,title:'Lakefront villa',listing_id:id(2)};
 assert.deepEqual(rankProperties([pool,water]).map(p=>p.listing_id),[id(2),id(1)]);
});
test('typos and feature references work without inventing a unique match or availability',()=>{
 const rows=[{title:'Villa Indigo | Pool'},{title:'Villa Lumi | Jacuzzi'},{title:'Villa Luna | Pool'}];
 assert.equal(matchPropertyNames(rows,'Indgo')[0].title,rows[0].title);
 assert.equal(matchPropertyNames(rows,'Villla Indigo')[0].title,rows[0].title);
 assert.equal(matchPropertyNames(rows,'zzzzzzzzzzz').length,0);
 assert.equal(matchesAmenity({title:'Arena',description_json:JSON.stringify({summary:'A football field.'})},'cancha de fútbol'),true);
 assert.equal(propertyDataWarnings({bedrooms:6,description_json:JSON.stringify({summary:'5 bedrooms • 4.5 bathrooms'})}).length,1);
});
test('ranking preserves all matches after live availability and capacity filters',async()=>{
 const c=new Catalog();const rows=Array.from({length:8},(_,i)=>({_id:id(i),title:i>=5?'Lakefront Cinema '+i:'Quiet Villa '+i,accommodates:i===7?2:10,bedrooms:4,address:{city:'Miami'},amenities:[]}));
 c.importPublicAudit({count:8,verifiedAt:new Date().toISOString(),source:'https://theglamhomes.guestybookings.com',rows:rows.map(p=>({title:p.title,url:'https://theglamhomes.guestybookings.com/en/properties/'+p._id}))});c.syncGuesty(rows);
 const t=new ConciergeTools({catalog:c,guesty:{listings:async()=>rows.filter(p=>p._id!==id(6))}});
 const result=await t.execute('search_properties',{destination:'Miami',guests:8,bedrooms:0,amenities:[],checkIn:'2099-01-01',checkOut:'2099-01-05',optionCount:5});
 assert.equal(result.properties[0].listingId,id(5));assert.equal(result.properties.length,6);assert.equal(result.totalMatches,6);
 assert.ok(!result.properties.some(p=>[id(6),id(7)].includes(p.listingId)));
 assert.equal((await t.execute('find_property',{name:'LAKEFRONT'})).totalMatches,3);
 assert.equal((await t.execute('compare_properties',{listingIds:[id(0),id(5)]})).properties.length,2);
 await assert.rejects(t.execute('compare_properties',{listingIds:[id(0),'ffffffffffffffffffffffff']}),/público/);
 c.close();
});
