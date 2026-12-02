import test from 'node:test';
import assert from 'node:assert/strict';
import {Catalog} from '../lib/catalog.mjs';
import {ConciergeTools} from '../lib/concierge-tools.mjs';
import {GlamAssistant} from '../lib/assistant.mjs';
const id='aaaaaaaaaaaaaaaaaaaaaaaa',hidden='bbbbbbbbbbbbbbbbbbbbbbbb';
function setup(){
 const catalog=new Catalog();
 catalog.importPublicAudit({count:1,verifiedAt:new Date().toISOString(),source:'https://theglamhomes.guestybookings.com/en/properties',rows:[{title:'Public Villa',url:'https://theglamhomes.guestybookings.com/en/properties/'+id}]});
 catalog.syncGuesty([id,hidden].map(_id=>({_id,title:_id===id?'Public Villa':'Internal Villa',accommodates:10,bedrooms:4,address:{city:'Miami'},amenities:['Pool'],publicDescription:{summary:'Private pool'}})));
 return catalog;
}
test('public reconciliation is atomic, excludes internal listings and expires',()=>{
 const c=setup();assert.equal(c.published().length,1);
 assert.throws(()=>c.importPublicAudit({count:2,rows:[],verifiedAt:new Date().toISOString(),source:'https://theglamhomes.guestybookings.com'}));
 assert.equal(c.published().length,1);
 c.db.prepare('UPDATE properties SET public_verified_at=?').run('2020-01-01T00:00:00Z');assert.throws(()=>c.published(),/renovar/);c.close();
});
test('availability intersects public membership, preserves query, rejects invalid stays and private IDs',async()=>{
 const c=setup();let query;
 const t=new ConciergeTools({catalog:c,guesty:{listings:async p=>{query=p;return [{_id:id},{_id:hidden}];}}});
 const args={destination:'Miami',guests:4,bedrooms:3,amenities:['pool'],checkIn:'2099-01-10',checkOut:'2099-01-15'};
 const result=await t.execute('search_properties',args);assert.equal(result.totalMatches,1);assert.equal(result.properties[0].listingId,id);
 assert.deepEqual(JSON.parse(query.available),{checkIn:args.checkIn,checkOut:args.checkOut,minOccupancy:4});
 assert.match(result.properties[0].bookingUrl,/minOccupancy=4/);
 await assert.rejects(t.execute('property_details',{listingId:hidden}),/público/);
 await assert.rejects(t.execute('search_properties',{...args,checkIn:'2020-01-01'}),/pasado/);
 await assert.rejects(t.execute('search_properties',{...args,checkOut:null}),/llegada/);
 await assert.rejects(t.execute('booking_link',{listingId:id,checkIn:args.checkIn,checkOut:args.checkOut,guests:11,language:'en'}),/capacidad/);
 c.close();
});
test('tool loop returns factual output to model and counts all usage',async()=>{
 let n=0;const bodies=[];const c=setup();
 const a=new GlamAssistant({apiKey:'test',tools:new ConciergeTools({catalog:c}),fetchImpl:async(_,opts)=>{
 bodies.push(JSON.parse(opts.body));n++;
 return new Response(JSON.stringify({status:'completed',usage:{input_tokens:10,output_tokens:5,total_tokens:15},output:n===1?[{type:'function_call',name:'catalog_summary',arguments:'{}',call_id:'c1'}]:[{type:'message',role:'assistant',content:[{type:'output_text',text:'One published listing.'}]}]}));
 }});
 assert.equal(await a.reply('How many?'),'One published listing.');
 const output=bodies[1].input.find(i=>i.type==='function_call_output');assert.equal(JSON.parse(output.output).publishedListings,1);
 assert.equal(a.usage.requests,2);assert.equal(a.usage.total_tokens,30);assert.equal(a.snapshot().length,2);c.close();
});
test('tool failure never exposes credentials or commits an unfinished exchange',async()=>{
 let n=0;
 const a=new GlamAssistant({apiKey:'test',tools:{definitions:[],execute:async()=>{throw new Error('secret');}},fetchImpl:async(_,opts)=>{
 n++;const b=JSON.parse(opts.body);
 if(n===2) assert.ok(!JSON.stringify(b.input).includes('secret'));
 return new Response(JSON.stringify({status:'completed',output:n===1?[{type:'function_call',name:'bad',arguments:'{}',call_id:'c1'}]:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Unable to verify.'}]}]}));
 }});
 assert.equal(await a.reply('Search'),'Unable to verify.');
});
