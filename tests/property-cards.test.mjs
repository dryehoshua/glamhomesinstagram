import test from 'node:test';
import assert from 'node:assert/strict';
import {propertyCards,carouselTools,cardReply} from '../lib/property-cards.mjs';
const stay={checkIn:'2026-12-12',checkOut:'2026-12-18',guests:8};
const props=Array.from({length:5},(_,i)=>({listingId:String(i).padStart(24,'a'),title:`Villa ${i}`,bedrooms:4,
  photoUrl:`https://assets.guesty.com/image/upload/v1/villa${i}.jpg`,
  bookingUrl:`https://theglamhomes.guestybookings.com/en/properties/${String(i).padStart(24,'a')}?checkIn=2026-12-12&checkOut=2026-12-18&minOccupancy=8`}));
const result=()=>({availability:'available_per_guesty_search',checkedAt:new Date().toISOString(),properties:props});
test('5 default cards or 3 explicitly requested; buttons preserve verified stay and image',()=>{
 const c=propertyCards(result(),stay);assert.equal(c.message.attachment.payload.elements.length,5);
 assert.equal(propertyCards(result(),stay,{count:3}).properties.length,3);
 assert.equal(c.message.attachment.payload.elements[0].buttons[0].url,props[0].bookingUrl);
 assert.equal(c.message.attachment.payload.elements[0].image_url,props[0].photoUrl);
 assert.equal(c.fallback.length,5);
});
test('never build available cards from stale, undated, mismatched, duplicate or foreign links',()=>{
 assert.equal(propertyCards({...result(),availability:'not_checked'},stay),null);
 assert.equal(propertyCards({...result(),checkedAt:'2000-01-01'},stay),null);
 assert.equal(propertyCards(result(),{...stay,guests:9}),null);
 assert.equal(propertyCards({...result(),properties:[{...props[0],bookingUrl:'https://example.com/'}]},stay),null);
 assert.equal(propertyCards({...result(),properties:[{...props[0],photoUrl:'http://127.0.0.1/private'}]},stay),null);
 assert.equal(propertyCards({...result(),properties:[props[0],props[0]]},stay).properties.length,1);
});
test('request-scoped wrapper exposes the same properties to model and cards without cross-conversation state',async()=>{
 const core={definitions:[],execute:async()=>result()};const a=carouselTools(core);const b=carouselTools(core);
 const r=await a.execute('search_properties',stay);assert.equal(r.properties.length,5);assert.equal(r.presentation.count,5);assert.equal(b.state.cards,null);
 const queue=cardReply('Aquí tienes opciones\n'+props[0].bookingUrl,a.state.cards);
 assert.equal(queue.length,2);assert.ok(!queue[0].text.includes('https://'));assert.equal(queue[1].message.attachment.payload.template_type,'generic');
 assert.equal(queue[1].fallback.length,5);
 const five=await b.execute('search_properties',{...stay,optionCount:5});assert.equal(five.presentation.count,5);
});
test('selection-enabled cards retain a web link and identify the selected villa via postback',()=>{
 const cards=propertyCards(result(),stay,{selection:true,count:5});
 for(const [i,card]of cards.message.attachment.payload.elements.entries()){
  assert.deepEqual(card.buttons[0],{type:'postback',title:'Choose villa',payload:'GH_SELECT_V1:'+props[i].listingId});assert.equal(card.buttons[1].url,props[i].bookingUrl);
 }
});
