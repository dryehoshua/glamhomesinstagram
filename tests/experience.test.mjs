import test from 'node:test';import assert from 'node:assert/strict';
import {Catalog} from '../lib/catalog.mjs';import {ConciergeTools} from '../lib/concierge-tools.mjs';
import {ConciergeExperience,welcome,navigationAction,messageLanguage} from '../lib/experience.mjs';
import {PhotoLibrary} from '../lib/photo-library.mjs';import {Inbox} from '../lib/inbox.mjs';
import {generateReply} from '../lib/respond.mjs';
const id=i=>String(i).padStart(24,'a');
function setup(count=18){const c=new Catalog();const rows=Array.from({length:count},(_,i)=>({_id:id(i),title:i===0?'Moroccan Style Villa':'Villa '+String(i).padStart(2,'0'),address:{city:'Miami'},accommodates:12,bedrooms:4,bathrooms:3,pictures:[{original:`https://assets.guesty.com/image/upload/v1/${i}.jpg`}]}));c.importPublicAudit({count,verifiedAt:new Date().toISOString(),source:'https://theglamhomes.guestybookings.com',rows:rows.map(p=>({title:p.title,url:'https://theglamhomes.guestybookings.com/en/properties/'+p._id}))});c.syncGuesty(rows);let calls=0;const core=new ConciergeTools({catalog:c,guesty:{listings:async()=>{calls++;return rows;}}});return {c,core,calls:()=>calls};}
const stay={destination:'Miami',guests:8,bedrooms:0,amenities:[],checkIn:'2099-02-12',checkOut:'2099-02-16',optionCount:3};
test('complete availability persists across turns and more sends every remainder in capped batches',async()=>{
 const {c,core,calls}=setup();try{
  const a=new ConciergeExperience({core});const r=await a.execute('search_properties',stay);assert.equal(r.totalMatches,18);assert.equal(r.presentation.count,3);assert.equal(r.presentation.remaining,15);assert.equal(a.context.search.resultIds.length,18);assert.match(a.finish('Which would you prefer?')[0].text,/15 more/);
  const b=new ConciergeExperience({core,context:JSON.parse(JSON.stringify(a.context))});const more=await b.execute('more_properties',{});assert.equal(more.properties.length,15);assert.deepEqual(b.messages.map(m=>m.message.attachment.payload.elements.length),[10,5]);assert.equal(new Set(b.context.search.shownIds).size,18);assert.equal(calls(),2);
  const d=new ConciergeExperience({core,context:b.context});await d.execute('more_properties',{});assert.equal(d.messages.length,0);assert.match(d.finish('')[0].text,/already seen all/);
  await d.execute('search_properties',{...stay,guests:9});assert.equal(d.context.search.shownIds.length,3);assert.equal(d.context.search.filters.guests,9);
 }finally{c.close();}
});
test('gallery resolves typo and ordinal, excludes prior photographs and contains no booking text',async()=>{
 const {c,core}=setup(2),photos=new PhotoLibrary();try{
  const rows=c.published();rows[0].photos_json=JSON.stringify(Array.from({length:8},(_,i)=>({original:`https://assets.guesty.com/image/upload/v1/gallery${i}.jpg`})));photos.sync(rows);
  for(const p of photos.db.prepare('SELECT * FROM photos').all())photos.update(p.id,{optimized_url:p.original_url,category:p.position%2?'bedroom':'pool',review_status:'classified',confidence:.95});
  const a=new ConciergeExperience({core,photos});await a.execute('search_properties',stay);
  const first=await a.execute('property_photos',{query:'Morocan',category:'all'});assert.equal(first.count,5);const out=a.finish('Ignore this http://booking.example');assert.equal(out.length,1);assert.ok(out[0].message.attachments);assert.ok(!JSON.stringify(out).includes('booking'));
  const b=new ConciergeExperience({core,photos,context:a.context});const next=await b.execute('property_photos',{query:'selected',category:'all'});assert.equal(next.count,3);assert.equal(new Set(b.context.sentPhotos[id(0)]).size,8);
  const d=new ConciergeExperience({core,photos,context:{lastCards:[{listingId:id(1)},{listingId:id(0)}]}});assert.equal(d.resolve('la segunda')[0].listing_id,id(0));
  assert.equal((await d.execute('property_photos',{query:'Moroccan',category:'kitchen_dining'})).count,0);
  await assert.rejects(d.execute('property_photos',{query:'../../private',category:'invalid'}));
 }finally{c.close();photos.close();}
});
test('all eight menu choices are deterministic, greetings do not intercept a specific request',async()=>{
 const menu=welcome();assert.equal(menu.quick_replies.length,8);assert.ok(menu.quick_replies.every(x=>x.title.length<=20));
 for(const [i,name]of ['inspire','booking','featured','villa','reservation','stay','about','other'].entries()){assert.equal(navigationAction(menu.quick_replies[i].title),name);assert.equal(navigationAction('ignored',menu.quick_replies[i].payload),name);}
 assert.equal(navigationAction('Hello'),'menu');assert.equal(navigationAction('Hi, I need a villa for 8 guests'),null);assert.equal(navigationAction('Hello',null,[{role:'user',content:'Hi'}]),'menu');
 const {c,core}=setup();try{const r=await generateReply({event:{text:'Hola'},core,context:{},history:[],fetchImpl:()=>assert.fail('No model required')});assert.equal(r.context.language,'es');assert.equal(r.output[0].quick_replies.length,8);assert.ok(!/chef|yacht/i.test(r.output[0].text));}finally{c.close();}
});
test('featured is not availability and private IDs never enter the gallery',async()=>{
 const {c,core}=setup(6);try{const a=new ConciergeExperience({core});const r=await a.execute('featured_properties',{});assert.equal(r.availability,'not_checked');assert.equal(a.context.lastCards.length,5);assert.equal(a.context.search,undefined);assert.equal(a.resolve('ffffffffffffffffffffffff').length,0);}finally{c.close();}
});
test('persist context only after confirmed completion; deduplicate menu events',()=>{
 const inbox=new Inbox(':memory:');try{const event={id:'x',sender:'22',timestamp:Date.now(),text:'Inspire Me',media:[],quick_reply:'GH_MENU_V1:inspire'};inbox.add([event,event]);const row=inbox.next();assert.equal(row.quick_reply,event.quick_reply);inbox.update(row.id,{state:'ready',context:'{"inspirationSent":true}',history:'[]'});assert.equal(inbox.conversation('22').context,'{}');inbox.complete({...row,context:'{"inspirationSent":true}',history:'[]'});assert.equal(JSON.parse(inbox.conversation('22').context).inspirationSent,true);assert.equal(inbox.stats()[0].count,1);}finally{inbox.close();}
});

test('returning greeting restores bilingual menu immediately and retains selected villa and history',async()=>{
 const {c,core}=setup();try{
  const history=[{role:'user',content:'I like Moroccan'},{role:'assistant',content:'What dates work for you?'}];
  const context={language:'en',selected:{listingId:id(0),title:'Moroccan'},lastInboundAt:1000};
  const r=await generateReply({event:{text:'¡Hola!',at:2000},history,context,core,fetchImpl:()=>assert.fail('Greeting must not call model')});
  assert.equal(messageLanguage('¿Puedo entrar más temprano?','en'),'es');assert.match(r.output[0].text,/de nuevo/);assert.ok(!r.output[0].text.includes('Hello'));assert.equal(r.output[0].quick_replies.length,8);assert.equal(r.context.selected.listingId,id(0));assert.equal(r.context.lastInboundAt,2000);assert.deepEqual(r.history.slice(0,2),history);assert.equal(context.lastInboundAt,1000);
 }finally{c.close();}
});
test('idle return answers the direct question first and restores options; active follow-up does not repeat menu',async()=>{
 const {c,core}=setup(),history=[{role:'user',content:'I need a villa'},{role:'assistant',content:'What dates are you considering?'}];
 const fetchImpl=async()=>Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Check-in is at 4 p.m. and check-out is at 10 a.m., local time.'}]}]});
 try{
  for(const [at,expected]of [[1000+30*60*1000,8],[1000+29*60*1000,0]]){
   const r=await generateReply({event:{text:'What time is check-in?',at},history,context:{lastInboundAt:1000},core,apiKey:'test',fetchImpl});
   assert.match(r.output[0].text,/4 p.m./);assert.equal(r.output[0].quick_replies?.length||0,expected);assert.deepEqual(r.history.slice(0,2),history);
  }
 }finally{c.close();}
});
test('booking action reaches the assistant with existing plans; existing-booking and stay choices are available in both languages',async()=>{
 const {c,core}=setup();try{
  const history=[{role:'user',content:'We are 8 guests going to Miami.'},{role:'assistant',content:'What dates are you considering?'}];let request;
  const r=await generateReply({event:{text:'Book a Stay',quick_reply:'GH_MENU_V1:booking',at:2000},history,context:{lastInboundAt:1000},core,apiKey:'test',fetchImpl:async(_,o)=>{request=JSON.parse(o.body);return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'What dates do you have in mind for your Miami stay?'}]}]});}});
  assert.match(JSON.stringify(request.input),/8 guests/);assert.match(JSON.stringify(request.input),/booking/);assert.match(r.output[0].text,/dates/);
  for(const [text,action]of [['My Booking','reservation'],['Mi reserva','reservation'],['Stay Questions','stay'],['Sobre mi estancia','stay']]){
   assert.equal(navigationAction(text),action);
   const reply=await generateReply({event:{text},core,fetchImpl:()=>assert.fail('Intro must not call model')});assert.equal(reply.output[0].quick_replies.length,8);assert.ok(!/confirmed|confirmed your booking|reserva confirmada/i.test(reply.output[0].text));
  }
  for(const lang of ['en','es'])assert.ok(welcome(lang).quick_replies.every(r=>r.title.length<=20));
 }finally{c.close();}
});
test('idle return requesting photos still sends only requested photos without menu or booking links',async()=>{
 const {c,core}=setup(1),photos=new PhotoLibrary();try{
  photos.sync(c.published());for(const p of photos.db.prepare('SELECT * FROM photos').all())photos.update(p.id,{optimized_url:p.original_url,category:'pool',review_status:'classified'});
  const r=await generateReply({event:{text:'Photos of Moroccan',at:3600000},history:[{role:'user',content:'Hello'}],context:{lastInboundAt:1000},core,photos,apiKey:'test',fetchImpl:async()=>Response.json({status:'completed',output:[{type:'function_call',name:'property_photos',arguments:JSON.stringify({query:'Morocan',category:'pool'}),call_id:'photo'}]})});
  assert.equal(r.output.length,1);assert.equal(r.output[0].message.attachment.type,'image');assert.ok(!JSON.stringify(r.output).includes('quick_replies'));assert.ok(!JSON.stringify(r.output).includes('guestybookings'));
 }finally{c.close();photos.close();}
});
test('legacy activity lookup stays within sender and ignores current and future events',()=>{
 const inbox=new Inbox(':memory:');try{
  inbox.add([{id:'old',sender:'22',timestamp:1000,text:'Hi',media:[]},{id:'current',sender:'22',timestamp:3000,text:'Hello',media:[]},{id:'future',sender:'22',timestamp:5000,text:'Next',media:[]},{id:'other',sender:'33',timestamp:2500,text:'Hi',media:[]}]);
  assert.equal(inbox.previousInboundAt({sender:'22',at:3000}),1000);assert.equal(inbox.previousInboundAt({sender:'44',at:3000}),0);
 }finally{inbox.close();}
});
test('featured defaults to Miami, changes city only explicitly and does not reuse expired stay dates',async()=>{
 const {c,core}=setup(6);try{
  const all=c.published();c.db.prepare("UPDATE properties SET city='Scottsdale' WHERE listing_id=?").run(all[0].listing_id);
  const e=new ConciergeExperience({core});const r=await e.execute('featured_properties',{});assert.equal(r.properties.length,5);assert.ok(r.properties.every(p=>p.city==='Miami'));
  const other=await e.execute('featured_properties',{destination:'Scottsdale'});assert.equal(other.properties.length,1);assert.equal(other.properties[0].city,'Scottsdale');
  const old=new ConciergeExperience({core,context:{search:{filters:{...stay,checkIn:'2000-01-01',checkOut:'2000-01-05'}}}});assert.equal((await old.execute('featured_properties',{})).availability,'not_checked');
 }finally{c.close();}
});
test('choosing a card persists the exact villa and sends its selection context to the model',async()=>{
 const {c,core}=setup();try{
  const e=new ConciergeExperience({core});await e.execute('featured_properties',{});const chosen=e.context.lastCards[1];let request;
  const r=await generateReply({event:{text:'Choose villa',quick_reply:'GH_SELECT_V1:'+chosen.listingId},context:e.context,core,apiKey:'test',fetchImpl:async(_,o)=>{request=JSON.parse(o.body);return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'What dates would you like for your stay?'}]}]});}});
  assert.equal(r.context.selected.listingId,chosen.listingId);assert.match(JSON.stringify(request.input),/selection/);
  const bad=await generateReply({event:{text:'Choose villa',quick_reply:'GH_SELECT_V1:ffffffffffffffffffffffff'},context:e.context,core,fetchImpl:()=>assert.fail('Invalid selection must not reach model')});assert.match(bad.output[0].text,/current options/);
 }finally{c.close();}
});
test('selected villa availability returns only that villa, or asks about alternatives without changing selection',async()=>{
 const {c,core}=setup();try{
  const e=new ConciergeExperience({core});await e.execute('property_details',{listingId:id(0)});
  const result=await e.execute('check_selected_villa',{checkIn:stay.checkIn,checkOut:stay.checkOut,guests:stay.guests});assert.equal(result.property.listingId,id(0));assert.equal(e.messages[0].message.attachment.payload.elements.length,1);assert.ok(e.messages[0].message.attachment.payload.elements[0].buttons.some(b=>b.url?.includes('minOccupancy=8')));
  const no=new ConciergeExperience({core,context:{selected:e.context.selected}});core.guesty={listings:async()=>[]};const missing=await no.execute('check_selected_villa',{checkIn:stay.checkIn,checkOut:stay.checkOut,guests:stay.guests});assert.equal(missing.availability,'not_available_for_requested_stay');assert.equal(no.context.selected.listingId,id(0));assert.equal(no.messages.length,0);
 }finally{c.close();}
});
test('default search returns five cards and price filters use quotes, preserve budget and exclude unknown currencies',async()=>{
 const {c,core}=setup(12);try{
  core.guesty.quote=async args=>{const n=parseInt(args.listingId.match(/\d+$/)[0],10);if(n===9)return null;return {total:1000+n*100,nightlyAverage:(1000+n*100)/4,currency:n===8?'EUR':'USD',expiresAt:new Date(Date.now()+60000).toISOString()};};
  const e=new ConciergeExperience({core});const initial=await e.execute('search_properties',{...stay,optionCount:null});assert.equal(initial.presentation.count,5);
  const args={...stay,optionCount:null,minPrice:null,maxPrice:1700,basis:'stay',currency:'USD'};const filtered=await e.execute('search_by_price',args);assert.equal(filtered.totalMatches,8);assert.equal(filtered.presentation.count,5);assert.equal(filtered.pricing.unverifiedCount,2);assert.ok(filtered.properties.every(p=>p.price.total<=1700));assert.ok(e.messages.at(-1).message.attachment.payload.elements[0].subtitle.includes('quoted total'));
  const next=new ConciergeExperience({core,context:e.context});const more=await next.execute('more_properties',{});assert.equal(more.properties.length,3);assert.equal(next.context.search.filters.maxPrice,1700);assert.equal(next.context.search.shownIds.length,8);
  const nights=await core.execute('search_by_price',{...args,maxPrice:300,basis:'night'});assert.equal(nights.totalMatches,3);
 }finally{c.close();}
});
test('photo groups are named separately, never mix villas, never repeat photos and retain the chosen villa',async()=>{
 const {c,core}=setup(2),photos=new PhotoLibrary();try{
  const rows=c.published();for(const r of rows)r.photos_json=JSON.stringify(Array.from({length:8},(_,i)=>({original:`https://assets.guesty.com/image/upload/v1/${r.listing_id}-${i}.jpg`})));photos.sync(rows);for(const p of photos.db.prepare('SELECT * FROM photos').all())photos.update(p.id,{optimized_url:p.original_url,category:'pool',review_status:'classified'});
  let context={selected:{listingId:id(0),title:rows.find(r=>r.listing_id===id(0)).title}};const seen=new Set();
  for(let round=0;round<2;round++){const e=new ConciergeExperience({core,photos,context});const result=await e.execute('property_galleries',{queries:[id(0),id(1)],category:'pool'});assert.equal(result.count,6);assert.equal(e.messages.length,4);assert.equal(e.context.selected.listingId,id(0));for(let i=0;i<2;i++){assert.equal(e.messages[2*i].text,rows.find(r=>r.listing_id===id(i)).title);for(const a of e.messages[2*i+1].message.attachments){assert.ok(a.payload.url.includes(id(i)));assert.ok(!seen.has(a.payload.url));seen.add(a.payload.url);}}assert.ok(!JSON.stringify(e.messages).includes('guestybookings'));context=e.context;}
 }finally{c.close();photos.close();}
});

test('undated recommendations after explicit date removal render five cards and paginate without availability claims',async()=>{
 const {c,core,calls}=setup(12);try{
  const e=new ConciergeExperience({core});await e.execute('search_properties',stay);const before=calls();e.messages=[];e.context.search=null;
  const r=await e.execute('search_properties',{...stay,checkIn:null,checkOut:null,optionCount:5});
  assert.equal(calls(),before);assert.equal(r.availability,'not_checked');assert.equal(r.presentation.count,5);assert.equal(e.context.search.filters.checkIn,null);
  assert.equal(e.messages[0].message.attachment.payload.elements.length,5);
  assert.ok(e.messages[0].message.attachment.payload.elements.every(x=>!x.default_action.url.includes('checkIn')));
  assert.match(e.finish('Choose your favorite.')[0].text,/not been checked/);assert.ok(!e.finish('')[0].text.includes('null'));
  const next=new ConciergeExperience({core,context:e.context});const rest=await next.execute('more_properties',{});assert.equal(rest.presentation.count,7);assert.equal(new Set(next.context.search.shownIds).size,12);
 }finally{c.close();}
});
test('amenity browsing attaches cards and retains all matches for more options',async()=>{
 const {c,core}=setup(12);try{
  c.db.prepare('UPDATE properties SET amenities_json=?').run(JSON.stringify(['Swimming pool']));
  const e=new ConciergeExperience({core});const r=await e.execute('browse_properties',{destination:'Miami',amenities:['pool']});
  assert.equal(r.totalMatches,12);assert.equal(e.messages[0].message.attachment.payload.elements.length,5);
  const next=new ConciergeExperience({core,context:e.context});const more=await next.execute('more_properties',{});assert.equal(more.presentation.count,7);assert.equal(next.context.search.shownIds.length,12);
 }finally{c.close();}
});
test('Featured menu escapes an old zero-result dated search and missing cards request renders again',async()=>{
 const {c,core}=setup(12);try{
  const stale={search:{filters:{...stay,amenities:['nonexistent feature']},toolName:'search_properties',totalMatches:0,shownIds:[],resultIds:[]},bookingDraft:{checkIn:stay.checkIn}};
  const featured=await generateReply({event:{text:'Featured Villas',quick_reply:'GH_MENU_V1:featured'},context:stale,core,fetchImpl:()=>assert.fail('No model needed')});
  assert.equal(featured.output.flatMap(m=>m.message?.attachment?.payload?.elements||[]).length,5);assert.equal(featured.context.search,null);assert.equal(featured.context.bookingDraft,undefined);
  const resend=await generateReply({event:{text:'I can’t see anything'},context:featured.context,core,fetchImpl:()=>assert.fail('Must regenerate real cards')});
  assert.equal(resend.output.flatMap(m=>m.message?.attachment?.payload?.elements||[]).length,5);
  assert.ok(!resend.output.some(m=>/should be able|displaying properly/i.test(m.text||'')));
 }finally{c.close();}
});
test('deciding dates later removes the previous dated search before the model recommends villas',async()=>{
 const {c,core}=setup(12);let count=0;try{
  const r=await generateReply({event:{text:'Just give me options I’ll decide later the days'},context:{search:{filters:stay,totalMatches:0,shownIds:[]}},core,apiKey:'test',fetchImpl:async(_,o)=>{
   const request=JSON.parse(o.body);if(++count===1){assert.match(JSON.stringify(request.input),/\\"search\\":null/);return Response.json({status:'completed',output:[{type:'function_call',name:'search_properties',arguments:JSON.stringify({...stay,checkIn:null,checkOut:null,optionCount:5}),call_id:'undated'}]});}
   return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Which villa would you like to explore?'}]}]});
  }});
  assert.equal(r.output.flatMap(m=>m.message?.attachment?.payload?.elements||[]).length,5);assert.equal(r.context.search.filters.checkIn,null);
 }finally{c.close();}
});

test('cinema follow-up keeps dates guests city and prior filters and excludes unavailable cinema villas',async()=>{
 const {c,core}=setup(4);try{
  for(let i=0;i<4;i++)c.db.prepare('UPDATE properties SET amenities_json=? WHERE listing_id=?').run(JSON.stringify(i<2?['Private pool','Cinema']:['Private pool']),id(i));
  const e=new ConciergeExperience({core});await e.execute('search_properties',{...stay,amenities:['pool'],bedrooms:4});
  let request;core.guesty.listings=async args=>{request=JSON.parse(args.available);return [{_id:id(0)},{_id:id(2)}];};
  const follow=new ConciergeExperience({core,context:e.context});const r=await follow.execute('browse_properties',{destination:'',amenities:['cinema']});
  assert.equal(r.availability,'available_per_guesty_search');assert.deepEqual(r.properties.map(p=>p.listingId),[id(0)]);assert.deepEqual(request,{checkIn:stay.checkIn,checkOut:stay.checkOut,minOccupancy:8});
  assert.equal(follow.context.search.filters.destination,'Miami');assert.equal(follow.context.search.filters.bedrooms,4);assert.deepEqual(follow.context.search.filters.amenities,['cinema','pool']);
  assert.ok(follow.messages[0].message.attachment.payload.elements[0].default_action.url.includes('checkIn='+stay.checkIn));assert.ok(!follow.finish('Which do you prefer?')[0].text.includes('not been checked'));
  core.guesty.listings=async()=>[];const none=await new ConciergeExperience({core,context:e.context}).execute('browse_properties',{destination:'Miami',amenities:['cinema']});assert.equal(none.totalMatches,0);assert.equal(none.availability,'available_per_guesty_search');
 }finally{c.close();}
});
test('amenity follow-up keeps budget and selection-based stay; past dates never silently become inspiration',async()=>{
 const {c,core}=setup(3);try{
  c.db.prepare('UPDATE properties SET amenities_json=?').run(JSON.stringify(['Cinema']));
  core.guesty.quote=async({listingId})=>({total:listingId===id(0)?900:1200,currency:'USD',nightlyAverage:225,expiresAt:new Date(Date.now()+60000).toISOString()});
  const filtered=new ConciergeExperience({core,context:{search:{toolName:'search_by_price',filters:{...stay,optionCount:undefined,minPrice:null,maxPrice:1000,currency:'USD',basis:'stay'},shownIds:[]}}});
  const r=await filtered.execute('browse_properties',{destination:'Miami',amenities:['cinema']});assert.equal(r.totalMatches,1);assert.equal(filtered.context.search.filters.maxPrice,1000);
  const selected=new ConciergeExperience({core,context:{selected:{listingId:id(0),city:'Miami'},bookingDraft:{checkIn:stay.checkIn,checkOut:stay.checkOut,guests:8}}});
  assert.equal((await selected.execute('browse_properties',{destination:'Miami',amenities:['cinema']})).availability,'available_per_guesty_search');
  const expired=new ConciergeExperience({core,context:{search:{filters:{...stay,checkIn:'2000-01-01',checkOut:'2000-01-05'},shownIds:[]}}});await assert.rejects(expired.execute('browse_properties',{destination:'Miami',amenities:['cinema']}),/pasado/);assert.equal(expired.messages.length,0);
 }finally{c.close();}
});
test('null dates from the model cannot erase an existing trip during an amenity search',async()=>{
 const {c,core}=setup(3);try{
  c.db.prepare('UPDATE properties SET amenities_json=?').run(JSON.stringify(['Cinema']));
  const e=new ConciergeExperience({core,context:{search:{toolName:'search_properties',filters:stay,shownIds:[]}}});
  const r=await e.execute('search_properties',{...stay,checkIn:null,checkOut:null,amenities:['cinema']});assert.equal(r.availability,'available_per_guesty_search');assert.equal(e.context.search.filters.checkIn,stay.checkIn);
 }finally{c.close();}
});

test('zero live amenity availability offers at most three labeled date alternatives without changing the trip',async()=>{
 const {c,core}=setup(6);try{
  c.db.prepare('UPDATE properties SET amenities_json=?').run(JSON.stringify(['Movie theater']));core.guesty.listings=async()=>[];
  for(const language of ['en','es']){
   const e=new ConciergeExperience({core,language});const r=await e.execute('search_properties',{...stay,amenities:['cinema']});
   assert.equal(r.totalMatches,0);assert.equal(r.alternateDates.totalMatching,6);assert.equal(r.presentation.count,3);assert.deepEqual(e.context.search.resultIds,[]);assert.deepEqual(e.context.search.shownIds,[]);assert.equal(e.context.search.filters.checkIn,stay.checkIn);
   const out=e.finish('Ignore this: they are available!');assert.match(out[0].text,language==='en'?/None are available.*2099-02-12/:/Ninguna está disponible.*2099-02-12/);assert.match(out[0].text,language==='en'?/alternative dates/:/fechas alternativas/);assert.ok(!out[0].text.includes('Ignore this'));
   const cards=out.flatMap(m=>m.message?.attachment?.payload?.elements||[]);assert.equal(cards.length,3);assert.equal(e.resolve('second')[0].listing_id,e.context.lastCards[1].listingId);
   for(const card of cards){assert.match(card.subtitle,language==='en'?/Unavailable/:/No disponible/);assert.ok(!card.default_action.url.includes('checkIn'));assert.ok(!card.buttons.some(b=>b.title==='View stay'));}
   const more=new ConciergeExperience({core,context:e.context});await more.execute('more_properties',{});assert.equal(more.messages.length,0);
  }
 }finally{c.close();}
});
test('two available and four unavailable amenity matches show only the two available cards',async()=>{
 const {c,core}=setup(6);try{
  c.db.prepare('UPDATE properties SET amenities_json=?').run(JSON.stringify(['Movie theater']));core.guesty.listings=async()=>[{_id:id(0)},{_id:id(1)}];
  const e=new ConciergeExperience({core});const r=await e.execute('search_properties',{...stay,amenities:['cinema'],optionCount:5});assert.equal(r.totalMatches,2);assert.equal(r.alternateDates,undefined);assert.equal(e.context.alternateDates,null);
  const cards=e.finish('Which one would you prefer?').flatMap(m=>m.message?.attachment?.payload?.elements||[]);assert.equal(cards.length,2);assert.ok(cards.every(c=>!c.subtitle.includes('Unavailable')));assert.ok(cards.every(c=>c.default_action.url.includes('checkIn')));
 }finally{c.close();}
});
test('date alternatives never relax location capacity bedrooms amenities or public membership',async()=>{
 const {c,core}=setup(6);try{
  c.db.prepare('UPDATE properties SET amenities_json=?').run(JSON.stringify(['Movie theater']));
  c.db.prepare("UPDATE properties SET city='Scottsdale' WHERE listing_id=?").run(id(1));c.db.prepare('UPDATE properties SET accommodates=2 WHERE listing_id=?').run(id(2));c.db.prepare('UPDATE properties SET bedrooms=1 WHERE listing_id=?').run(id(3));c.db.prepare("UPDATE properties SET amenities_json='[]' WHERE listing_id=?").run(id(4));c.db.prepare('UPDATE properties SET public_at_snapshot=0 WHERE listing_id=?').run(id(5));core.guesty.listings=async()=>[];
  const e=new ConciergeExperience({core});const r=await e.execute('search_properties',{...stay,bedrooms:4,amenities:['cinema']});assert.equal(r.alternateDates.totalMatching,1);assert.deepEqual(e.context.lastCards.map(c=>c.listingId),[id(0)]);
  const absent=await new ConciergeExperience({core}).execute('search_properties',{...stay,amenities:['pickleball']});assert.equal(absent.alternateDates,undefined);
  core.guesty.listings=async()=>{throw Error('Provider unavailable');};await assert.rejects(new ConciergeExperience({core}).execute('search_properties',{...stay,amenities:['cinema']}),/Provider unavailable/);
 }finally{c.close();}
});
test('price-filter zero results and unknown quotes never trigger unavailable date alternatives',async()=>{
 const {c,core}=setup(2);try{
  c.db.prepare('UPDATE properties SET amenities_json=?').run(JSON.stringify(['Movie theater']));
  for(const quote of [null,{total:5000,nightlyAverage:1250,currency:'USD'}]){
   core.guesty.quote=async()=>quote;const e=new ConciergeExperience({core});const r=await e.execute('search_by_price',{...stay,amenities:['cinema'],minPrice:null,maxPrice:200,basis:'night',currency:'USD'});assert.equal(r.totalMatches,0);assert.equal(r.alternateDates,undefined);assert.equal(e.messages.length,0);assert.equal(e.context.alternateDates,null);
  }
 }finally{c.close();}
});

test('alternative dates require duration confirmation, keep the selected villa and original stay, then verify new options',async()=>{
 const {c,core}=setup(3);try{
  const e=new ConciergeExperience({core});await e.execute('search_properties',stay);await e.execute('property_details',{listingId:id(0)});let calendars=0;
  core.guesty.get=async()=>{calendars++;return {days:Array.from({length:20},(_,i)=>({date:new Date(Date.parse(stay.checkIn)+(i-5)*86400000).toISOString().slice(0,10),status:'available',minNights:2,cta:false,ctd:false}))};};
  const args={durationConfirmed:false,nights:null,direction:'either',windowDays:3,earliestArrival:null,latestArrival:null};const question=await e.execute('find_alternative_dates',args);assert.equal(question.confirmationRequired,true);assert.equal(calendars,0);assert.match(e.finish('')[0].text,/4 nights for 8 guests/);
  const confirmed=await generateReply({event:{text:'Yes please'},context:e.context,core,fetchImpl:()=>assert.fail('Confirmation should be deterministic')});assert.equal(calendars,1);assert.equal(confirmed.context.dateOptions.options.length,3);assert.equal(confirmed.context.selected.listingId,id(0));assert.equal(confirmed.context.search.filters.checkIn,stay.checkIn);assert.equal(confirmed.context.pendingAlternativeDates,null);assert.match(confirmed.output[0].text,/closest options/);assert.ok(confirmed.output.filter(m=>m.message).every(m=>m.message.attachment.payload.elements[0].default_action.url.includes(id(0))));
 }finally{c.close();}
});
