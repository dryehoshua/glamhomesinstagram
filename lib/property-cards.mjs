import {validatePropertyURL,validateStay} from './catalog.mjs';
import {splitText} from './instagram.mjs';
import {safeImage} from './photo-library.mjs';

const short=(value,max)=>Array.from(String(value||'')).slice(0,max).join('');
const publicImage=safeImage;

// Input comes only from a successful live availability search, never model-written URLs.
export function propertyCards(result,stay,{count=5,language='en',now=Date.now(),inspiration=false,selection=false,unavailable=false}={}){
  if(!Number.isInteger(count)||count<1||count>10)throw new Error('El carrusel admite de 1 a 10 opciones.');
  if(!inspiration){
   if(result?.availability!=='available_per_guesty_search'||!result.checkedAt)return null;
   const age=now-Date.parse(result.checkedAt);if(!Number.isFinite(age)||age< -300000||age>300000)return null;
   validateStay(stay);
  }
  const selected=[];const ids=new Set();
  for(const p of result.properties||[]){
    if(ids.has(p.listingId))continue;
    try{
      validatePropertyURL(p.bookingUrl,p.listingId);
      const url=new URL(p.bookingUrl);
      if(!inspiration&&(url.searchParams.get('checkIn')!==stay.checkIn||url.searchParams.get('checkOut')!==stay.checkOut||url.searchParams.get('minOccupancy')!==String(stay.guests)))continue;
      const photo=publicImage(p.photoUrl);if(!photo)continue;
      ids.add(p.listingId);selected.push({...p,photoUrl:photo});
      if(selected.length===count)break;
    }catch{continue;}
  }
  if(!selected.length)return null;
  const es=language==='es';
  const elements=selected.map(p=>({title:short(p.title,80),image_url:p.photoUrl,
    subtitle:short(`${unavailable?(es?'No disponible para esas fechas · ':'Unavailable for these dates · '):''}${p.price?`${p.price.currency} ${p.price.total.toFixed(2)} ${es?'total cotizado':'quoted total'} · `:''}${p.dataWarnings?.length?(es?'Distribución por confirmar':'Layout to confirm'):`${p.bedrooms} ${es?'hab.':'bedrooms'}`} · ${p.bathrooms??'—'} ${es?'baños':'baths'}${p.highlights?.length?' · '+p.highlights.slice(0,2).map(f=>es?f.es:f.en).join(' · '):''}`,80),
    default_action:{type:'web_url',url:p.bookingUrl},
    buttons:[...(selection?[{type:'postback',title:es?'Elegir villa':'Choose villa',payload:'GH_SELECT_V1:'+p.listingId}]:[]),{type:'web_url',url:p.bookingUrl,title:inspiration?(es?'Ver villa':'View villa'):(es?'Ver estancia':'View stay')}]}));
  return {properties:selected,message:{attachment:{type:'template',payload:{template_type:'generic',elements}}},
    fallback:selected.flatMap(p=>splitText(`${p.title}\n${inspiration?'':`${stay.checkIn} → ${stay.checkOut} · ${stay.guests} ${es?'huéspedes':'guests'}\n`}${p.bookingUrl}`).map(text=>({text})))};
}

export function carouselTools(core,{count=5,language='en'}={}){
  const state={cards:null};
  return {state,definitions:core.definitions,async execute(name,args){
    const result=await core.execute(name,args);
    if(name!=='search_properties')return result;
    state.cards=propertyCards(result,args,{count:args.optionCount??count,language});
    if(!state.cards)return result;
    return {...result,properties:state.cards.properties,presentation:{type:'instagram_carousel',count:state.cards.properties.length,
      instruction:'These exact properties will be sent as photo cards with date-specific booking buttons. Briefly introduce them in the customer language. Do not print URLs, promise previews, or say the cards were already delivered. Do not recommend additional properties. Mention final price/conditions are confirmed when opening the stay.'}};
  }};
}

export function cardReply(reply,cards){
  if(!cards)return splitText(reply).map(text=>({text}));
  let text=reply;
  for(const p of cards.properties)text=text.split(p.bookingUrl).join('');
  text=text.replace(/\n{3,}/g,'\n\n').trim();
  return [...splitText(text).map(text=>({text})),{message:cards.message,fallback:cards.fallback}];
}
