import test from 'node:test';
import assert from 'node:assert/strict';
import {minimumStay} from '../lib/stay-policy.mjs';
import {brandFaq,supportIncident} from '../lib/brand-faq.mjs';
import {applyBrandVoice} from '../lib/brand-voice.mjs';
import {generateReply} from '../lib/respond.mjs';
import {ConciergeExperience,welcome} from '../lib/experience.mjs';
import {ConciergeTools} from '../lib/concierge-tools.mjs';
import {Catalog} from '../lib/catalog.mjs';
import {GuestyClient} from '../lib/guesty.mjs';
import {matchPropertyNames,matchesAmenity} from '../lib/property-ranking.mjs';
import {nearestStays,addDays} from '../lib/alternative-dates.mjs';
import {handoffSummary} from '../lib/handoff-context.mjs';

const id='a'.repeat(24),stay={destination:'Miami',guests:8,bedrooms:0,amenities:[],checkIn:'2027-01-15',checkOut:'2027-01-17'};
function setup(){
 const c=new Catalog();const rows=[{_id:id,title:'Test villa',address:{city:'Miami'},accommodates:12,bedrooms:4,pictures:[]}];
 c.importPublicAudit({count:1,verifiedAt:new Date().toISOString(),source:'https://theglamhomes.guestybookings.com',rows:[{title:'Test villa',url:'https://theglamhomes.guestybookings.com/en/properties/'+id}]});c.syncGuesty(rows);
 const calls=[];const guesty={listings:async a=>{calls.push(a);return rows;},quote:async()=>assert.fail('Invalid stay must not request a quote')};
 return {c,calls,core:new ConciergeTools({catalog:c,guesty})};
}
test('minimum applies to sleeping nights, excluding checkout, and handles month/year boundaries',()=>{
 for(const [checkIn,checkOut,minimumNights,eligible] of [
  ['2027-01-13','2027-01-15',2,true],['2027-01-14','2027-01-16',3,false],
  ['2027-01-15','2027-01-18',3,true],['2027-01-16','2027-01-18',3,false],
  ['2027-01-17','2027-01-19',2,true],['2027-01-18','2027-01-19',2,false],
  ['2026-12-31','2027-01-02',3,false],['2027-01-31','2027-02-02',2,true]
 ])assert.deepEqual([minimumStay({checkIn,checkOut}).minimumNights,minimumStay({checkIn,checkOut}).eligible],[minimumNights,eligible],checkIn);
 assert.equal(minimumStay({checkIn:'bad',checkOut:'bad'}),null);
});
test('invalid stay stops availability, budget search, quote and booking link before remote calls',async()=>{
 const {c,core,calls}=setup();try{
  assert.equal((await core.execute('search_properties',stay)).availability,'minimum_stay_not_met');
  const p=await core.execute('search_by_price',{...stay,minPrice:null,maxPrice:900,basis:'night',currency:'USD'});assert.equal(p.availability,'minimum_stay_not_met');
  const link=await core.execute('booking_link',{listingId:id,checkIn:stay.checkIn,checkOut:stay.checkOut,guests:8,language:'en'});assert.equal(link.availability,'minimum_stay_not_met');assert.equal(link.url,undefined);
  const client=new GuestyClient({fetchImpl:()=>assert.fail('No HTTP request')});await assert.rejects(client.quote({listingId:id,...stay}),/minimum stay/);
  assert.equal(calls.length,0);
 }finally{c.close();}
});
test('minimum reply cannot claim no inventory or silently replace a saved trip; amenity follow-up retains pending dates',async()=>{
 const {c,core,calls}=setup();try{
  const e=new ConciergeExperience({core,language:'es',context:{search:{filters:{...stay,checkIn:'2027-02-01',checkOut:'2027-02-05'}}}});
  await e.execute('search_properties',stay);const output=e.finish('No hay casas. Ya extendí tus fechas.');assert.equal(output.length,1);assert.match(output[0].text,/mínimo es de 3/);assert.doesNotMatch(output[0].text,/No hay|extendí/);
  const next=new ConciergeExperience({core,context:e.context});await next.execute('browse_properties',{destination:'Miami',amenities:['cinema']});assert.equal(next.modelContext().pendingMinimumStay.checkIn,stay.checkIn);assert.equal(calls.length,0);
  await next.execute('search_properties',{...stay,checkOut:'2027-01-18'});assert.equal(next.context.pendingMinimumStay,undefined);assert.equal(calls.length,1);assert.doesNotMatch(next.finish('Explore these villas')[0].text,/mínimo|require at least/);
 }finally{c.close();}
});
test('selected villa cannot bypass minimum and clears pending duration after a valid change',async()=>{
 const {c,core,calls}=setup();try{
  const e=new ConciergeExperience({core,context:{selected:{listingId:id}}});
  await e.execute('check_selected_villa',{checkIn:stay.checkIn,checkOut:stay.checkOut,guests:8});assert.equal(e.messages.length,0);assert.equal(calls.length,0);
  const n=new ConciergeExperience({core,context:e.context});await n.execute('check_selected_villa',{checkIn:stay.checkIn,checkOut:'2027-01-18',guests:8});assert.equal(n.context.pendingMinimumStay,undefined);assert.equal(n.context.bookingDraft.available,true);
 }finally{c.close();}
});
test('two-night nearest alternatives skip Fri/Sat and preserve stricter property minimums',async()=>{
 const original={checkIn:'2027-01-15',checkOut:'2027-01-17',guests:8};
 const rows=Array.from({length:16},(_,n)=>({date:addDays('2027-01-10',n),minNights:n===7?4:1,cta:false,ctd:false,blocks:{b:false}}));
 const result=await nearestStays({guesty:{get:async()=>({days:rows}),listings:async()=>[{_id:id}]},listingId:id,original,nights:2,guests:8,windowDays:5,today:'2027-01-10'});
 assert.ok(result.options.length);assert.ok(result.options.every(s=>minimumStay(s).eligible));assert.ok(!result.options.some(s=>s.checkIn==='2027-01-17'));assert.ok(result.options.every(s=>(Date.parse(s.checkOut)-Date.parse(s.checkIn))/86400000===2));
});
test('approved aliases resolve only within published inventory and amenity synonyms remain useful',()=>{
 const p={listing_id:'69a877b30ab4dc0053eb5c34',title:'Unique Private Racing Track Villa',description_json:'{}',amenities_json:'[]'};
 assert.deepEqual(matchPropertyNames([p],'la casa Speedway Retreat'),[p]);assert.deepEqual(matchPropertyNames([],'Speedway Retreat'),[]);
 assert.equal(matchesAmenity(p,'go-karts'),true);assert.equal(matchesAmenity({...p,title:'Villa with Lazy River'},'rio lento'),true);
});
test('policy FAQ is conditional for payment, preserves budget and never authorizes a party',()=>{
 assert.match(brandFaq('Tengo que pagar todo?',{},'es'),/Generalmente.*30%.*15 días.*según/);
 assert.match(brandFaq('Quiero descuento',{search:{filters:{maxPrice:900}}},'es'),/mantener tu presupuesto/);
 assert.match(brandFaq('Can I hire a DJ?',{},'en'),/don’t allow DJs/);
 assert.match(brandFaq('Puedo organizar una fiesta?',{},'es'),/No permitimos/);
 assert.match(brandFaq('Puedo reservar una noche?',{},'es'),/2 noches.*3.*viernes o sábado/);
 assert.match(brandFaq('late check-out?',{},'en'),/fee.*availability/);
});
test('current incidents escalate without repeated requests and reuse remembered contact',async()=>{
 for(const [text,type] of [['No puedo entrar a la propiedad','access'],['La piscina no está caliente','amenity'],['La casa está sucia','cleanliness'],['Huele a gas','safety']]){
  const contact={name:'Ana López',phone:'+525555550147'};
  const r=await generateReply({event:{text},context:{language:'es',contact},core:{definitions:[]},fetchImpl:()=>assert.fail('Incident must use local escalation')});
  assert.equal(r.escalation,true);assert.deepEqual(r.callback,contact);assert.equal(r.supportIssue,type);assert.doesNotMatch(r.output[0].text,/Me compartes|cuál es tu teléfono|enviado|avisado/);
  if(type==='safety')assert.match(r.supportIntro,/ponte a salvo.*emergencia/);
 }
});
test('hypothetical incidents do not send alerts; genuine repeat while collecting is not a duplicate escalation',async()=>{
 for(const text of ['Qué pasa si no puedo entrar?','What if the pool is not heated?','If the AC is broken, what happens?'])assert.equal(supportIncident(text),null);
 const a=await generateReply({event:{text:'No puedo entrar'},context:{language:'es'},core:{definitions:[]}});
 const b=await generateReply({event:{text:'No puedo entrar'},context:a.context,history:a.history,core:{definitions:[]}});assert.equal(a.escalation,true);assert.equal(b.escalation,undefined);assert.match(b.output[0].text,/nombre.*teléfono/);
 const summary=handoffSummary({supportCase:{type:'access'}},[{role:'user',content:'influencer collaboration'}]);assert.match(summary,/acceso/);assert.doesNotMatch(summary,/colaboracion/);
});
test('new tone preserves identity and payloads, and does not strip all inspiration emojis',()=>{
 assert.match(welcome('es',{returning:true,address:'Ana'}).text,/Ana.*😊.*virtual/);
 const url='https://example.com/su-estancia?token=x';const out=[{text:'¿Puede completar su reserva? Le comparto las opciones.',message:{quick_replies:[{title:'Reservar',payload:'GH_MENU_V1:booking'}],url}}];
 applyBrandVoice(out,'es');assert.match(out[0].text,/Puedes completar tu reserva.*Te comparto/);assert.equal(out[0].message.url,url);assert.equal(out[0].message.quick_replies[0].payload,'GH_MENU_V1:booking');
 const e=new ConciergeExperience({core:{definitions:[]}});assert.equal((e.finish('We’d love to host you! 😊 🏡')[0].text.match(/\p{Extended_Pictographic}/gu)||[]).length,1);
});

test('accepting an extra night does not get trapped in the minimum-stay FAQ',()=>{
 for(const text of ['Sí, agrega una noche','Yes, add one night','Podemos extender una noche'])assert.equal(brandFaq(text,{},'es'),null);
});
test('a combined check-in and checkout question answers both without sending the guest elsewhere',()=>{
 for(const [text,lang] of [['A qué hora son check-in y check-out?','es'],['What time are check-in and check-out?','en']]){
  const r=brandFaq(text,{},lang);assert.match(r,/4 pm/);assert.match(r,/10 am/);
 }
});
