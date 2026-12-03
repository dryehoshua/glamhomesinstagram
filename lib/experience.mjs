import {matchesDestination,stayLabel,guestText} from './guest-language.mjs';
import {quoteSummary} from './quote-presentation.mjs';
import {publicDetails} from './concierge-tools.mjs';
import {rankProperties,matchPropertyNames,matchesAmenity} from './property-ranking.mjs';
import {propertyCards} from './property-cards.mjs';
import {splitText} from './instagram.mjs';
import {PHOTO_CATEGORIES} from './photo-library.mjs';
import {nearestStays,stayNights} from './alternative-dates.mjs';
import {buildBookingLink} from './catalog.mjs';
import {minimumStayReply} from './stay-policy.mjs';

const titles={en:['Inspire Me','Book a Stay','Featured Villas','Villa Information','My Booking','Stay Questions','About Glam Homes','Other'],es:['Inspírame','Reservar estancia','Villas destacadas','Información de villa','Mi reserva','Sobre mi estancia','Sobre Glam Homes','Otra consulta']};
const actions=['inspire','booking','featured','villa','reservation','stay','about','other'];
export const SESSION_IDLE_MS=30*60*1000;
export function sessionNavigation(event,context={},history=[]){
 const at=Number(event.at||event.timestamp)||Date.now(),last=Number(context.lastInboundAt)||0;
 return {at,returning:history.length>0,reopened:history.length>0&&(!last||at-last>=SESSION_IDLE_MS)};
}
export function menuReplies(language='en'){return titles[language==='es'?'es':'en'].map((title,i)=>({content_type:'text',title,payload:'GH_MENU_V1:'+actions[i]}));}
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function messageLanguage(text,previous='en'){
 if(/\b(casas?|personas?|cotizar|cotizacion|noche|noches|huespedes|autos|estacionamiento|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|mismas fechas)\b/.test(norm(text)))return 'es';
 if(/\b(puedo|podria|puede|pueden|entrada|salida|llegar|temprano|cuanto|cuando|donde|tiene|tienen|reserva|estancia|reservacion)\b/.test(norm(text)))return 'es';
 if(/\b(hola|buenos d[ií]as|buenas tardes|buenas noches|gracias|quiero|quisiera|puede|fotos|mas opciones|todas|hu[eé]spedes|piscina|informaci[oó]n|insp[ií]r[ae]me|sobre glam|otra consulta|villas destacadas|reservar estancia|mi reserva|sobre mi estancia)\b/i.test(text))return 'es';
 if(/\b(hello|hi|thanks|please|want|looking|what|can|cannot|house|pool|check|show|pictures|photos|more|all|guests|about|featured|inspire|other|booking|book a stay|stay questions|villa information)\b/i.test(text))return 'en';return previous;
}
export function navigationAction(text,payload,history=[]){
 if(/^GH_MENU_V1:(inspire|about|villa|featured|other|booking|reservation|stay)$/.test(payload||''))return payload.split(':')[1];
 const value=norm(text).replace(/^[¡!¿?\s]+|[!.?\s]+$/g,'').trim();
 if(['menu','show menu','main menu','ver menu'].includes(value))return 'menu';
 for(const lang of ['en','es']){const i=titles[lang].findIndex(t=>norm(t)===value);if(i>=0)return actions[i];}
 if(['booking','book now','reservar','reservas'].includes(value))return 'booking';
 if(['my reservation','mi reservacion'].includes(value))return 'reservation';
 if(/^(hi|hello|hey|hola|good morning|good afternoon|good evening|buenos dias|buenas tardes|buenas noches)(?:[ ,]+(?:again|de nuevo|glam homes))?$/.test(value))return 'menu';
 return null;
}
export function welcome(language='en',{returning=false,address=''}={}){
 const es=language==='es',name=address?', '+address:'';return {text:es?`${returning?'Qué gusto tenerte de vuelta'+name:'Hola'+name+'! Cómo estás?'} 😊 Soy tu concierge virtual de Glam Homes. Cuéntame, buscas una villa o necesitas ayuda con tu estancia?`:`${returning?'Great to have you back'+name:'Hi'+name+'! How are you?'} 😊 I’m your virtual concierge at Glam Homes. Are you looking for a villa or need help with your stay?`,quick_replies:menuReplies(language)};
}
const def=(name,description,properties)=>({type:'function',name,description,strict:true,parameters:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}});
const extras=[
 def('destination_properties','Show published inventory for a city or state without asserting availability. Arizona/AZ includes Scottsdale. Use when asked which properties we have in a destination; do not misreport unavailable dates as no catalog properties.',{destination:{type:'string'}}),
 def('find_alternative_dates','For the selected villa only, find up to 3 nearest live available stays around the original arrival. First call with durationConfirmed=false to ask whether to keep the same number of nights, unless the guest has explicitly confirmed duration. Keep original dates until the guest chooses. Default window 30 days either side; expand only if requested. Respect explicit arrival bounds.',{durationConfirmed:{type:'boolean'},nights:{type:['integer','null'],minimum:1,maximum:60},direction:{type:'string',enum:['either','before','after']},windowDays:{type:'integer',minimum:1,maximum:90},earliestArrival:{type:['string','null']},latestArrival:{type:['string','null']}}),
 def('property_galleries','Send separate labeled photo groups for 2 to 5 named or previously shown villas. Use listing IDs from lastCards for photos of each/all options. Three new photos per villa; no booking links.',{queries:{type:'array',items:{type:'string'},minItems:2,maxItems:5},category:{type:'string',enum:PHOTO_CATEGORIES}}),
 def('check_selected_villa','Check live availability for the explicitly selected villa after collecting arrival, departure and guests. Prioritize this villa rather than starting a general recommendation search. Does not place a hold or confirm a booking.',{checkIn:{type:'string'},checkOut:{type:'string'},guests:{type:'integer',minimum:1,maximum:100}}),
 def('more_properties','Recheck the saved search and show ALL remaining available matching villas, excluding those already delivered. Use for more/all options or asking whether there are other options.',{}),
 def('featured_properties','Five ranked public villas. Default destination is Miami; provide another city ONLY if the guest explicitly requests it. With a current complete dated search, use live availability. Otherwise inspiration only.',{destination:{type:['string','null']}}),
 def('property_photos','Send photographs directly in chat, never a booking link. Query is a villa name/ID, ordinal such as second/segunda, or selected when unambiguous. Excludes previously sent images.',{query:{type:'string'},category:{type:'string',enum:PHOTO_CATEGORIES}}),
];
const compact=p=>({listingId:p.listingId,title:p.title,city:p.city,highlights:p.highlights,dataWarnings:p.dataWarnings,bedrooms:p.bedrooms,bathrooms:p.bathrooms,...(p.price?{price:p.price}:{})});
export class ConciergeExperience{
 constructor({core,photos=null,context={},language='en',accountId=''}){
  Object.assign(this,{core,photos,language,accountId});this.context=structuredClone(context||{});this.context.language=language;
  this.definitions=[...core.definitions,...extras];this.messages=[];this.gallery=false;this.searchPresentation=null;
 }
 modelContext(){return {language:this.language,customer:{name:this.context.contact?.name||null,hasPhone:!!this.context.contact?.phone,instagramUsername:this.context.identity?.username||null},serviceRecovery:this.context.serviceRecovery||null,session:this.session||null,search:this.context.search?{filters:this.context.search.filters,totalMatches:this.context.search.totalMatches,checkedAt:this.context.search.checkedAt,shownCount:this.context.search.shownIds?.length||0}:null,bookingDraft:this.context.bookingDraft||null,alternateDates:this.context.alternateDates||null,dateOptions:this.context.dateOptions||null,pendingAlternativeDates:this.context.pendingAlternativeDates||null,pendingMinimumStay:this.context.pendingMinimumStay||null,selected:this.context.selected||null,lastCards:this.context.lastCards||[]};}
 resolve(query){
  const rows=this.core.catalog.published(),q=norm(query);let id;
  if(/^[a-f0-9]{24}$/.test(q))id=q;
  else if(['','selected','esa','esa villa','that one','this one'].includes(q))id=this.context.selected?.listingId||((this.context.lastCards||[]).length===1?this.context.lastCards[0].listingId:null);
  else {const m=q.match(/\b(first|primera|second|segunda|third|tercera|fourth|cuarta|fifth|quinta|[1-5])\b/);if(m){const n={first:0,primera:0,second:1,segunda:1,third:2,tercera:2,fourth:3,cuarta:3,fifth:4,quinta:4}[m[1]]??Number(m[1])-1;id=this.context.lastCards?.[n]?.listingId;}}
  if(id)return rows.filter(p=>p.listing_id===id);
  if(['','selected','esa','esa villa','that one','this one'].includes(q))return (this.context.lastCards||[]).map(p=>rows.find(r=>r.listing_id===p.listingId)).filter(Boolean);
  let found=matchPropertyNames(rows,query);if(!found.length){found=rows.filter(p=>(this.context.lastCards||[]).some(c=>c.listingId===p.listing_id)&&matchesAmenity(p,query));}return found;
 }
 withPhoto(p){const photo=this.photos?.hero(p.listingId);return {...p,photoUrl:photo?.optimized_url||p.photoUrl};}
 savedDatedSearch(){
  const pending=this.context.pendingMinimumStay;
  if(pending?.checkIn&&pending.checkOut&&pending.guests){const {rule,toolName='search_properties',...filters}=pending;return {toolName,filters:{destination:this.context.selected?.city||'Miami',bedrooms:0,amenities:[],...filters}};}
  const saved=this.context.search;
  if(saved?.filters?.checkIn&&saved.filters.checkOut&&saved.filters.guests)return saved;
  const draft=this.context.bookingDraft;
  if(draft?.checkIn&&draft.checkOut&&draft.guests)return {toolName:'search_properties',filters:{destination:this.context.selected?.city||'Miami',bedrooms:0,amenities:[],checkIn:draft.checkIn,checkOut:draft.checkOut,guests:draft.guests}};
  return null;
 }
 async search(args,more=false,toolName='search_properties'){
  const saved=this.savedDatedSearch();
  if(toolName==='search_properties'&&!args.checkIn&&!args.checkOut&&saved){
   args={...saved.filters,...args,checkIn:saved.filters.checkIn,checkOut:saved.filters.checkOut};
   if(saved.toolName==='search_by_price'){toolName='search_by_price';for(const k of ['minPrice','maxPrice','basis','currency'])args[k]=saved.filters[k];}
  }
  const result=await this.core.execute(toolName,args);
  return this.presentSearch(result,args,more,toolName);
 }
 presentSearch(result,args,more=false,toolName='search_properties'){
  if(result.availability==='minimum_stay_not_met'){this.minimumStay=result.rule;this.context.pendingMinimumStay={...args,toolName,rule:result.rule};return result;}
  delete this.context.pendingMinimumStay;this.minimumStay=null;
  if(!['available_per_guesty_search','not_checked'].includes(result.availability))return result;
  const inspiration=result.availability==='not_checked';
  const filters={destination:args.destination,guests:args.guests,bedrooms:args.bedrooms,amenities:[...args.amenities].sort(),checkIn:args.checkIn,checkOut:args.checkOut};
  if(toolName==='search_by_price')Object.assign(filters,{minPrice:args.minPrice,maxPrice:args.maxPrice,basis:args.basis,currency:args.currency});
  const previous=this.context.search,same=previous&&JSON.stringify(previous.filters)===JSON.stringify(filters);
  const shown=more&&same?previous.shownIds:[];
  const eligible=result.properties.filter(p=>!shown.includes(p.listingId));
  const selected=(more?eligible:eligible.slice(0,args.optionCount||5)).map(p=>this.withPhoto({...p,bookingUrl:inspiration?p.publicUrl:p.bookingUrl}));
  this.context.search={filters,toolName,totalMatches:result.totalMatches,checkedAt:result.checkedAt,resultIds:result.properties.map(p=>p.listingId),shownIds:[...new Set([...shown,...selected.map(p=>p.listingId)])]};
  if(!same){this.context.selected=null;this.context.pendingAlternativeDates=null;this.context.dateOptions=null;}
  this.context.lastCards=selected.map(compact);
  const remaining=result.properties.filter(p=>!this.context.search.shownIds.includes(p.listingId)).length;
  this.searchPresentation={total:result.totalMatches,count:selected.length,remaining,more,stay:filters,pricing:result.pricing,pricedProperties:selected,inspiration};
  this.addCards(selected,result,filters,inspiration);
  if(!more&&!inspiration&&result.totalMatches===0&&result.alternateDates?.properties.length){
   const alternatives=result.alternateDates.properties.slice(0,3).map(p=>this.withPhoto({...p,bookingUrl:p.publicUrl}));
   // Keep the dated search empty. These are a separate set, not available results.
   this.context.lastCards=alternatives.map(compact);
   this.context.alternateDates={originalFilters:filters,listingIds:alternatives.map(p=>p.listingId),checkedAt:result.checkedAt};
   this.searchPresentation.alternatives=alternatives;
   this.addCards(alternatives,result,filters,true,true);
   return {...result,properties:[],presentation:{type:'instagram_carousel',count:alternatives.length,availableCount:0,instruction:'These cards are NOT available for the requested stay. The transport lists up to three verified amenity matches and asks about alternative dates. Do not claim other dates are available, change the stored dates, repeat this text or run an undated search.'}};
  }
  this.context.alternateDates=null;
  return {...result,properties:selected.map(compact),presentation:{type:'instagram_carousel',count:selected.length,totalMatches:result.totalMatches,remaining,
   instruction:'Do not list villa names or repeat availability disclaimers: the cards and introduction already provide them. Ask only which of these options the guest prefers, or relate one verified feature to their expressed preference. The system will state the exact count, stay, guests and remaining options, then attach these cards. If preferences are known and a selected villa has a matching verified highlight, briefly connect that feature to their stay, then ask which of THESE villas they would like to explore. Otherwise ask that question warmly. At most two short sentences. Do not ask about other options before they have assessed these. Do not repeat counts, URLs, dates, prices already printed on cards, lengthy descriptions or booking engine caveats. Price coverage and fees/taxes explanations are also added by the transport; do not repeat them. If no options remain, the system will say so.'}};
 }
 addCards(properties,result,stay,inspiration,unavailable=false){
  for(let i=0;i<properties.length;i+=10){const group=properties.slice(i,i+10),cards=propertyCards({...result,properties:group},stay,{count:group.length,language:this.language,inspiration,selection:true,unavailable});
   if(cards)this.messages.push({message:cards.message,fallback:cards.fallback});
   const represented=new Set(cards?.properties.map(p=>p.listingId)||[]);
   for(const p of group.filter(p=>!represented.has(p.listingId)))this.messages.push(...splitText(`${p.title}\n${p.bookingUrl}`).map(text=>({text})));
  }
 }
 async execute(name,args={}){
  if(name==='destination_properties'){
   if(typeof args.destination!=='string'||args.destination.length>100||Object.keys(args).length!==1)throw Error('Invalid destination');
   const matches=rankProperties(this.core.catalog.published().filter(p=>matchesDestination(p,args.destination)));const props=matches.slice(0,5).map(publicDetails).map(p=>this.withPhoto({...p,bookingUrl:p.publicUrl}));this.context.lastCards=props.map(compact);this.context.discovery={destination:args.destination};this.addCards(props,{availability:'not_checked'},null,true);return {publishedCount:matches.length,properties:props.map(compact),availability:'not_checked',instruction:'Say these properties exist in this destination, not that they are available. Cards will be attached. Ask only missing dates and guests, or offer to check the saved stay here. If none, say no published catalog matches, not no availability.'};
  }
  if(name==='find_alternative_dates'){
   if(Object.keys(args).some(k=>!['durationConfirmed','nights','direction','windowDays','earliestArrival','latestArrival'].includes(k))||typeof args.durationConfirmed!=='boolean')throw Error('Invalid alternative-date request');
   const p=this.core.catalog.published().find(p=>p.listing_id===this.context.selected?.listingId);
   if(!p)return {error:'Ask which villa they want alternative dates for. Do not select a villa yourself.'};
   const draft=this.context.bookingDraft;
   const original=draft?.listingId===p.listing_id?draft:this.savedDatedSearch()?.filters;
   if(!original?.checkIn||!original?.checkOut||!original?.guests)return {error:'Ask for the missing original arrival, departure and guest count.'};
   if(p.accommodates<original.guests)return {error:'This villa cannot accommodate the saved group. Do not search different dates as a solution to capacity.'};
   const nights=args.nights??stayNights(original);
   if(!args.durationConfirmed){
    this.context.pendingAlternativeDates={...args,nights,listingId:p.listing_id};
    this.dateConfirmation={title:p.title,nights,guests:original.guests};
    return {confirmationRequired:true,nights,guests:original.guests,instruction:'The transport asks whether to keep this duration. Wait for confirmation before searching.'};
   }
   const saved=this.context.search,budget=saved?.toolName==='search_by_price'?saved.filters:null;
   const result=await nearestStays({guesty:this.core.guesty,listingId:p.listing_id,original,nights,guests:original.guests,windowDays:args.windowDays,direction:args.direction,earliestArrival:args.earliestArrival,latestArrival:args.latestArrival,budget});
   this.context.pendingAlternativeDates=null;this.context.lastCards=[compact(publicDetails(p))];
   this.context.dateOptions={listingId:p.listing_id,original:{...original},...result};this.dateSearch={title:p.title,...result};
   const dateCards=[];
   // One card per date window; each retains the selected villa's ID and exact URL.
   for(const stay of result.options){const prop=this.withPhoto({...publicDetails(p),bookingUrl:buildBookingLink(p,stay,this.language),...(stay.price?{price:stay.price}:{})});const cards=propertyCards({availability:'available_per_guesty_search',checkedAt:stay.checkedAt,properties:[prop]},stay,{count:1,language:this.language});if(cards){cards.message.attachment.payload.elements[0].subtitle=`${stay.checkIn} – ${stay.checkOut} · ${nights} ${this.language==='es'?'noches':'nights'}`;dateCards.push(cards);}else this.messages.push({text:`${stay.checkIn} – ${stay.checkOut}\n${prop.bookingUrl}`});}
   if(dateCards.length)this.messages.push({message:{attachment:{type:'template',payload:{template_type:'generic',elements:dateCards.flatMap(c=>c.message.attachment.payload.elements)}}},fallback:dateCards.flatMap(c=>c.fallback)});
   return {title:p.title,...result,instruction:'The transport lists verified date options and asks which works. Original dates and selected villa remain unchanged. If incomplete, do not claim these are the absolute nearest or all possible stays. No reservation is held.'};
  }
  if(name==='check_selected_villa'){
   if(Object.keys(args).some(k=>!['checkIn','checkOut','guests'].includes(k)))throw Error('Unexpected selected-villa arguments');
   const p=this.core.catalog.published().find(p=>p.listing_id===this.context.selected?.listingId);
   if(!p)return {error:'No selected public villa. Ask the guest which villa they prefer.'};
   const result=await this.core.execute('search_properties',{destination:p.city||'',bedrooms:0,amenities:[],...args,optionCount:3});
   if(result.availability==='minimum_stay_not_met'){this.minimumStay=result.rule;this.context.pendingMinimumStay={...args,rule:result.rule};return result;}
   if(result.availability!=='available_per_guesty_search')return {error:'Live availability could not be verified. Do not claim availability or generate a reservation confirmation.'};
   delete this.context.pendingMinimumStay;this.minimumStay=null;
   const available=result.properties.find(x=>x.listingId===p.listing_id);
   this.context.bookingDraft={...args,listingId:p.listing_id,checkedAt:result.checkedAt,available:!!available};
   if(available){
    const selected=this.withPhoto(available);this.addCards([selected],result,args,false);this.context.lastCards=[compact(selected)];
    return {property:compact(selected),availability:result.availability,checkedAt:result.checkedAt,stay:args,presentation:{type:'instagram_carousel',instruction:'The chosen villa is available in this live search. State the dates and guest count briefly, then invite the guest to View stay for current price and booking. A hold or confirmed reservation has NOT been created. Do not print URLs.'}};
   }
   return {property:compact(publicDetails(p)),availability:'not_available_for_requested_stay',stay:args,capacity:p.accommodates,alternativeCount:result.totalMatches,instruction:'The selected villa does not match availability/capacity for this stay. State this clearly and ask whether the guest prefers different dates or similar villas. Do not replace their selection or send alternatives before they choose.'};
  }
  if(name==='search_properties'||name==='search_by_price')return this.search(args,false,name);
  if(name==='browse_properties'){
   if(Object.keys(args).some(k=>!['destination','amenities'].includes(k))||typeof args.destination!=='string'||!Array.isArray(args.amenities)||!args.amenities.length||args.amenities.length>5||args.amenities.some(x=>typeof x!=='string'||x.length<2||x.length>80))throw Error('Invalid browse filters');
   const saved=this.savedDatedSearch();
   if(saved){
    // Amenity follow-ups refine the trip, never silently broaden into inspiration.
    return this.search({...saved.filters,amenities:[...new Set([...(saved.filters.amenities||[]),...args.amenities])],optionCount:5},false,saved.toolName||'search_properties');
   }
   const result=await this.core.execute(name,args);
   return this.presentSearch(result,{...args,checkIn:null,checkOut:null},false,name);
  }
  if(name==='more_properties'){
   if(Object.keys(args).length)throw Error('Unexpected arguments');
   if(!this.context.search)return {error:'No saved complete search. Ask for missing destination, dates and guests; do not invent them.'};
   const saved=this.context.search;
   if(saved.toolName==='browse_properties'){
    const args={destination:saved.filters.destination,amenities:saved.filters.amenities};
    return this.presentSearch(await this.core.execute('browse_properties',args),{...args,checkIn:null,checkOut:null},true,'browse_properties');
   }
   return this.search({...saved.filters,optionCount:5},true,saved.toolName||'search_properties');
  }
  if(name==='featured_properties'){
   if(Object.keys(args).some(k=>k!=='destination')||(args.destination!=null&&(typeof args.destination!=='string'||args.destination.length>100)))throw Error('Unexpected arguments');
   const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
   const recentSearch=this.session?.reopened?null:this.context.search;
   const destination=args.destination??recentSearch?.filters.destination??'Miami';
   if(recentSearch&&recentSearch.filters.checkIn>=today)return this.search({...recentSearch.filters,destination,optionCount:5},false,recentSearch.toolName||'search_properties');
   const props=rankProperties(this.core.catalog.published().filter(p=>matchesDestination(p,destination))).slice(0,5).map(publicDetails).map(p=>this.withPhoto({...p,bookingUrl:p.publicUrl}));
   this.context.lastCards=props.map(compact);this.context.selected=null;this.addCards(props,{availability:'not_checked'},null,true);
   return {properties:props.map(compact),destination,availability:'not_checked',ranking:'Editorial ranking by verified features; not occupancy or popularity.',presentation:{type:'instagram_carousel',instruction:'Featured villas for inspiration only. Invite the guest to choose a villa; ask for missing dates and guests AFTER selection. No URLs or unverified popularity claims.'}};
  }
  if(name==='property_galleries'){
   if(Object.keys(args).some(k=>!['queries','category'].includes(k))||!Array.isArray(args.queries)||args.queries.length<2||args.queries.length>5||args.queries.some(q=>typeof q!=='string'||q.length>100)||!PHOTO_CATEGORIES.includes(args.category))throw Error('Invalid gallery group');
   const matches=args.queries.map(q=>this.resolve(q));if(matches.some(m=>m.length!==1))return {error:'One or more villas are ambiguous. Clarify names before sending any gallery.'};
   const ids=matches.map(m=>m[0].listing_id);if(new Set(ids).size!==ids.length)return {error:'Duplicate villa references. Clarify the distinct villas requested.'};
   const previous=this.context.selected,messages=[],titles=[];let count=0;this.photoLimit=3;
   try{for(const row of matches.map(m=>m[0])){const result=await this.execute('property_photos',{query:row.listing_id,category:args.category});if(!result.count)continue;messages.push({text:row.title},...this.messages);titles.push(row.title);count+=result.count;}}
   finally{this.photoLimit=5;this.context.selected=previous;}
   this.messages=messages;this.gallery=count>0;this.galleryTitle=titles.join('; ');this.context.lastGalleryListingIds=ids;
   return {count,title:this.galleryTitle,presentation:{type:'instagram_photos',instruction:'Separate named galleries will be sent. No additional text or reservation links.'}};
  }
  if(name==='property_photos'){
   if(Object.keys(args).some(k=>!['query','category'].includes(k))||typeof args.query!=='string'||args.query.length>100||!PHOTO_CATEGORIES.includes(args.category))throw Error('Invalid gallery request');
   const found=this.resolve(args.query);if(found.length!==1)return {matches:found.slice(0,5).map(p=>({listingId:p.listing_id,title:p.title})),instruction:'Ask which villa; do not send photos from multiple villas.'};
   const p=found[0];this.context.selected=compact(publicDetails(p));
   const seen=this.context.sentPhotos?.[p.listing_id]||[];
   const selection=this.photos?.select(p.listing_id,{category:args.category,exclude:seen,count:this.photoLimit||5});
   if(!selection?.photos.length)return {count:0,instruction:'No additional verified photos available for this villa/category. Say so briefly; do not send booking links or unrelated photos.'};
   const attachments=selection.photos.map(photo=>({type:'image',payload:this.photos.attachment(this.accountId,photo.id)?{attachment_id:this.photos.attachment(this.accountId,photo.id)}:{url:photo.optimized_url}}));
   this.messages=[{message:attachments.length===1?{attachment:attachments[0]}:{attachments},fallback:selection.photos.map(p=>({attachment:{type:'image',payload:{url:p.optimized_url}}}))}];this.gallery=true;this.galleryTitle=p.title;
   this.context.sentPhotos||={};this.context.sentPhotos[p.listing_id]=[...seen,...selection.photos.map(p=>p.id)];
   return {title:p.title,count:attachments.length,remaining:selection.remaining,presentation:{type:'instagram_photos',instruction:'Photos only will be sent by the transport. Do not send any booking link or claim inability to attach photos.'}};
  }
  const result=await this.core.execute(name,args);
  if(name==='property_details'){if(this.context.selected?.listingId!==result.listingId){this.context.pendingAlternativeDates=null;this.context.dateOptions=null;}this.context.selected=compact(result);}
  if(name==='find_property'&&result.totalMatches===1)this.context.selected=compact(result.properties[0]);
  return result;
 }
 finish(reply){
  if(this.minimumStay)return [{text:minimumStayReply(this.minimumStay,this.language)}];
  if(this.gallery)return this.messages;
  const es=this.language==='es';let prefix='';
  if(this.dateConfirmation){const {title,nights,guests}=this.dateConfirmation;return [{text:es?`Con gusto revisaré otras fechas para ${title}. ¿Desea mantener ${nights} noches para ${guests} huéspedes?`:`I’d be happy to check alternative dates for ${title}. Would you like to keep ${nights} nights for ${guests} guests?`}];}
  if(this.dateSearch){const r=this.dateSearch;const dates=r.options.map((s,i)=>`${i+1}. ${s.checkIn} – ${s.checkOut}`).join('\n');const intro=r.options.length?(es?`Estas son ${r.complete?'las opciones más cercanas':'las opciones que pude verificar'} para ${r.title}, ${r.nights} noches y ${r.guests} huéspedes:`:`These are ${r.complete?'the closest options':'the options I could verify'} for ${r.title}, ${r.nights} nights and ${r.guests} guests:`):(es?`No ${r.complete?'encontré':'pude confirmar'} estancias que cumplan los criterios para ${r.title}.`:`I ${r.complete?'found no matching stays':'could not confirm matching stays'} for ${r.title}.`);const scope=es?`Revisé llegadas del ${r.range.start} al ${r.range.end}.`:`I checked arrivals from ${r.range.start} to ${r.range.end}.`;const question=r.options.length?(es?'¿Cuál de estas fechas le conviene?':'Which of these dates works for you?'):(es?'¿Desea que amplíe el rango de búsqueda?':'Would you like me to expand the search range?');return [...splitText([intro,dates,scope,!r.complete?(es?'La verificación no se completó para todo el rango.':'Verification could not be completed for the full range.'):'',question].filter(Boolean).join('\n')).map(text=>({text})),...this.messages];}
  if(this.searchPresentation?.alternatives){
   const {alternatives,stay,pricing}=this.searchPresentation;
   const names=alternatives.map(p=>p.title).join('; '),count=alternatives.length;
   const text=es?`${count===1?'Esta villa cumple':'Estas villas cumplen'} con las amenidades y la capacidad que busca: ${names}. Ninguna está disponible para ${stay.checkIn} – ${stay.checkOut}, ${stay.guests} huéspedes.${pricing?' El precio para otras fechas está por confirmar.':''} ¿Le gustaría explorar fechas alternativas?`:`${count===1?'This villa matches':'These villas match'} your requested amenities and group size: ${names}. None ${count===1?'is':'are'} available for ${stay.checkIn} – ${stay.checkOut}, ${stay.guests} guests.${pricing?' Prices for other dates have not been checked.':''} Would you like to explore alternative dates?`;
   return [...splitText(text).map(text=>({text})),...this.messages];
  }
  if(this.searchPresentation){const {total,count,remaining,more,stay,inspiration}=this.searchPresentation;
   const dates=stayLabel(stay.checkIn,stay.checkOut,this.language);
   prefix=es?`${total===1?'Hay 1 villa disponible':`Hay ${total} villas disponibles`} para ${dates}, ${stay.guests} huéspedes.`:`I found ${total} available ${total===1?'villa':'villas'} for ${dates}, ${stay.guests} guests.`;
   if(inspiration)prefix=es?`Encontré ${total} villas que coinciden con sus preferencias. Aún no he comprobado disponibilidad para una estancia.`:`I found ${total} villas matching your preferences. Availability for a stay has not been checked yet.`;
   if(count)prefix+=es?` Le comparto ${count}${more?' opciones adicionales':' opciones'}.`:` Here are ${count}${more?' additional options':' options'}.`;
   if(remaining)prefix+=es?` Hay ${remaining} más; puedo enviárselas si estas no le convencen.`:` There are ${remaining} more; I can share them if these do not suit your stay.`;
   else if(more&&!count)prefix+=es?' Ya le he mostrado todas las coincidencias actuales.':' You have already seen all the current matches.';
   const pricing=this.searchPresentation.pricing;
   if(pricing){
    prefix=(es?`Encontré ${total} opciones con precio verificado que cumplen su presupuesto para ${dates}, ${stay.guests} huéspedes.`:`I found ${total} options with verified quotes matching your budget for ${dates}, ${stay.guests} guests.`)+(count?(es?` Le comparto ${count}.`:` Here are ${count}.`):'');
    if(remaining)prefix+=es?` Hay ${remaining} más.`:` There are ${remaining} more.`;
    if(pricing.unverifiedCount)prefix+=es?` No pude verificar el precio de ${pricing.unverifiedCount} villas y las excluí del filtro.`:` I couldn’t verify prices for ${pricing.unverifiedCount} villas, so they are excluded from this filter.`;
    if(count)prefix+=es?' Las cotizaciones incluyen los cargos e impuestos indicados por Guesty; el precio final se confirma al reservar.':' These quotes include Guesty’s listed fees and taxes; checkout confirms the final price.';
   }
  }
  if(this.searchPresentation?.pricing){const {total,remaining,stay,pricing,pricedProperties}=this.searchPresentation;const budget=pricing.minPrice!=null||pricing.maxPrice!=null;const intro=es?`Encontré ${total} ${total===1?'opción':'opciones'} con precio verificado${budget?' dentro de su presupuesto':''} para ${stayLabel(stay.checkIn,stay.checkOut,'es')}, ${stay.guests} huéspedes.`:`I found ${total} ${total===1?'option':'options'} with verified pricing${budget?' within your budget':''} for ${stayLabel(stay.checkIn,stay.checkOut,'en')}, ${stay.guests} guests.`;const lines=pricedProperties.map(p=>quoteSummary(p,this.language));const pending=pricing.unverifiedCount?(es?`Queda pendiente verificar el precio de ${pricing.unverifiedCount} ${pricing.unverifiedCount===1?'villa':'villas'}; no ${pricing.unverifiedCount===1?'está incluida':'están incluidas'} en estas opciones.`:`Pricing for ${pricing.unverifiedCount} ${pricing.unverifiedCount===1?'villa remains':'villas remain'} unverified; ${pricing.unverifiedCount===1?'it is':'they are'} not included here.`):'';const ending=total?(es?`Los importes incluyen los cargos e impuestos cotizados; se confirman al reservar. Revise plazos y penalizaciones de cancelación antes de pagar.${remaining?' Hay '+remaining+' opciones adicionales.':''} ¿Cuál desea explorar?`:`Amounts include the quoted fees and taxes and are confirmed at booking. Review cancellation deadlines and penalties before payment.${remaining?' There are '+remaining+' more options.':''} Which would you like to explore?`):(es?'¿Desea ajustar los criterios o que confirmemos las cotizaciones pendientes?':'Would you like to adjust the criteria or have the pending quotes confirmed?');return [...splitText([intro,...lines,pending,ending].filter(Boolean).join('\n\n')).map(text=>({text})),...this.messages];}
  let emojiCount=0;
  let text=String(reply||'').replace(/\*\*([^*]+)\*\*/g,'$1').replace(/\p{Extended_Pictographic}\uFE0F?/gu,emoji=>emojiCount++===0?emoji:'');
  if(this.messages.length)text=text.replace(/https?:\/\/\S+/g,'');
  return [...splitText([prefix,text.trim()].filter(Boolean).join('\n\n')).map(text=>({text})),...this.messages];
 }
}
