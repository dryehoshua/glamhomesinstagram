import {matchesDestination} from './guest-language.mjs';
import {propertyPolicies,loadPolicies} from './property-policies.mjs';
import { buildBookingLink, validateStay } from './catalog.mjs';
import {minimumStay} from './stay-policy.mjs';
import {rankProperties,propertyHighlights,normalizePropertyName,matchPropertyNames,matchesAmenity,propertyDataWarnings} from './property-ranking.mjs';

const string = {type:'string'};
const nullableString = {type:['string','null']};
const integer = {type:'integer',minimum:1,maximum:100};
const definition = (name,description,properties) => ({type:'function',name,description,strict:true,
  parameters:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}});

export const CONCIERGE_TOOLS = [
  definition('catalog_summary','Count of currently verified public listings and destinations.',{}),
  definition('search_properties','Search ONLY published Glam Homes listings. Supply both dates to check live Guesty availability; null dates means inspiration only, never confirmed availability. Amenity keywords in English. Empty destination searches all; Miami means Miami city, not all South Florida.',{
    destination:string, guests:integer, bedrooms:{type:'integer',minimum:0,maximum:30},
    amenities:{type:'array',items:string,maxItems:8}, checkIn:nullableString,checkOut:nullableString,
    optionCount:{type:['integer','null'],enum:[3,5,null]},
  }),
  definition('find_property','Find a published villa by its name, without requiring dates or guest count. Returns public details; multiple matches require clarification.',{name:string}),
  definition('browse_properties','Answer which published villas have a feature, such as soccer/football court, cinema or pickleball, without requiring NEW dates or guests. In a conversation with saved dates this refines the live search and preserves guests, location, budget and previous filters. Only without a saved stay is this inspiration. Empty destination means all cities. Use amenity names, not full questions.',{destination:string,amenities:{type:'array',items:string,minItems:1,maxItems:5}}),
  definition('compare_properties','Compare public facts for 2 or 3 known published listing IDs. Does not check availability or prices.',{listingIds:{type:'array',items:string,minItems:2,maxItems:3}}),
  definition('property_policies','Confirmed parking car limit, outdoor speaker permission, quiet hours and house rules for one public villa. Use for policy follow-ups; do not infer limits from amenities. Unknown rules are explicitly marked.',{listingId:string}),
  definition('property_details','Public description, capacity and amenities for one published listing. No private stay instructions.',{listingId:string}),
  definition('booking_link','Generate a verified property URL with dates and total guests. A link is not a reservation or price quote.',{
    listingId:string,checkIn:string,checkOut:string,guests:integer,language:{type:'string',enum:['en','es']},
  }),
];
CONCIERGE_TOOLS.push(definition('search_by_price','Live available villas filtered by a real Guesty direct quote. Default destination Miami. Ask whether budget is total stay or per night if unclear. Nightly budget uses average including the fees and taxes quoted; final website checkout can differ. Use null max/min for cheapest options without a specified limit.',{
 ...CONCIERGE_TOOLS.find(t=>t.name==='search_properties').parameters.properties,
 minPrice:{type:['number','null'],minimum:0},maxPrice:{type:['number','null'],minimum:0},basis:{type:'string',enum:['stay','night']},currency:{type:'string',pattern:'^[A-Z]{3}$'}
}));

export function publicDetails(p) {
  return {listingId:p.listing_id,title:p.title,city:p.city,guests:p.accommodates,bedrooms:p.bedrooms,
    bathrooms:p.bathrooms,beds:p.beds,description:JSON.parse(p.description_json||'{}'),amenities:JSON.parse(p.amenities_json||'[]'),
    highlights:propertyHighlights(p),
    dataWarnings:propertyDataWarnings(p),
    publicUrl:p.public_url,photoUrl:JSON.parse(p.photos_json||'[]')[0]?.original||p.image_url,
    publicationVerifiedAt:p.public_verified_at,detailsSyncedAt:p.details_synced_at};
}
function currentStay(args) {
  validateStay(args);
  const today = new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  if (args.checkIn < today) throw new Error('La llegada está en el pasado; confirma el año con el huésped.');
  return args;
}

export class ConciergeTools {
  constructor({catalog,guesty,policiesPath}) { this.catalog=catalog; this.guesty=guesty; this.policiesPath=policiesPath; this.definitions=CONCIERGE_TOOLS; }
  async execute(name,args={}) {
    const schema=this.definitions.find(t=>t.name===name)?.parameters;
    if (!schema || !args || typeof args!=='object' || Array.isArray(args)
      || Object.keys(args).some(k=>!Object.hasOwn(schema.properties,k))
      || schema.required.some(k=>k!=='optionCount'&&!Object.hasOwn(args,k))) throw new Error('Herramienta o argumentos inválidos.');
    const rows=this.catalog.published(); // Fail closed if public membership is stale.
    if (name==='catalog_summary') return {publishedListings:rows.length,verifiedAt:rows[0].public_verified_at,
      cities:[...new Set(rows.map(p=>p.city))].sort(),destinations:[...new Set(rows.map(p=>p.city))].sort().map(city=>({city,state:rows.find(p=>p.city===city).state,count:rows.filter(p=>p.city===city).length})),note:'Listing count; not independently deduplicated physical homes.'};
    if(name==='find_property'){
      if(typeof args.name!=='string'||args.name.length>100||normalizePropertyName(args.name).length<3)throw new Error('Nombre inválido.');
      const matches=matchPropertyNames(rows,args.name);
      return {totalMatches:matches.length,properties:matches.slice(0,5).map(publicDetails),availability:'not_checked',instruction:matches.length>1?'Ask which villa; do not merge their features.':'Answer from the description and amenities; missing data is unknown, not a negative.'};
    }
    if(name==='browse_properties'){
      if(typeof args.destination!=='string'||args.destination.length>100||!Array.isArray(args.amenities)||!args.amenities.length||args.amenities.length>5||args.amenities.some(a=>typeof a!=='string'||a.length<2||a.length>80))throw new Error('Filtros inválidos.');
      const matches=rankProperties(rows.filter(p=>matchesDestination(p,args.destination)&&args.amenities.every(a=>matchesAmenity(p,a))));
      return {totalMatches:matches.length,properties:matches.map(publicDetails),availability:'not_checked',instruction:'Answer the amenity question directly, identify the city, and state availability has not been checked. If several match a vague reference, clarify which one; do not merge facts.'};
    }
    if(name==='compare_properties'){
      if(!Array.isArray(args.listingIds)||args.listingIds.length<2||args.listingIds.length>3||new Set(args.listingIds).size!==args.listingIds.length)throw new Error('Comparación inválida.');
      const selected=args.listingIds.map(id=>rows.find(p=>p.listing_id===id));
      if(selected.some(p=>!p))throw new Error('Propiedad fuera del catálogo público.');
      return {properties:selected.map(publicDetails),availability:'not_checked',instruction:'Compare only requested facts. Unknown is not absent. Do not infer prices or availability.'};
    }
    if(name==='search_properties'||name==='search_by_price') {
      if((args.optionCount!=null&&![3,5].includes(args.optionCount))||typeof args.destination!=='string' || args.destination.length>100 || !Number.isSafeInteger(args.guests)
        || args.guests<1 || args.guests>100 || !Number.isSafeInteger(args.bedrooms) || args.bedrooms<0 || args.bedrooms>30
        || !Array.isArray(args.amenities) || args.amenities.length>8 || args.amenities.some(a=>typeof a!=='string'||a.length>80)
        || ![args.checkIn,args.checkOut].every(d=>d===null||typeof d==='string')) throw new Error('Filtros inválidos.');
      if(Boolean(args.checkIn)!==Boolean(args.checkOut)) throw new Error('Se requieren llegada y salida.');
      if(name==='search_by_price'&&(!args.checkIn||!['night','stay'].includes(args.basis)||!/^[A-Z]{3}$/.test(args.currency)||[args.minPrice,args.maxPrice].some(v=>v!==null&&(!Number.isFinite(v)||v<0))||(args.minPrice!==null&&args.maxPrice!==null&&args.minPrice>args.maxPrice)))throw Error('Fechas, moneda o presupuesto inválidos.');
      let candidates=rows.filter(p=>p.accommodates>=args.guests && p.bedrooms>=args.bedrooms
        && matchesDestination(p,args.destination)
        && args.amenities.every(a=>matchesAmenity(p,a)));
      const featureMatches=candidates;
      let checkedAt=null;
      if(args.checkIn) {
        currentStay(args);
        const rule=minimumStay(args);
        if(rule&&!rule.eligible)return {availability:'minimum_stay_not_met',properties:[],rule,stay:args,instruction:'Company minimum stay not met; this is NOT lack of inventory. Ask permission to extend or change dates; do not silently change the requested stay.'};
        const available=await this.guesty.listings({available:JSON.stringify({checkIn:args.checkIn,checkOut:args.checkOut,minOccupancy:args.guests})});
        const ids=new Set(available.map(p=>p._id));
        candidates=candidates.filter(p=>ids.has(p.listing_id));
        checkedAt=new Date().toISOString();
      }
      candidates=rankProperties(candidates);
      // Only a successful empty availability result permits date alternatives.
      // Price exclusions and provider errors must never imply unavailability.
      const alternateDates=checkedAt&&!candidates.length&&args.amenities.length&&featureMatches.length
        ?{totalMatching:featureMatches.length,properties:rankProperties(featureMatches).slice(0,3).map(publicDetails),availability:'not_available_for_requested_stay',otherDatesChecked:false}:null;
      let pricing=null;const prices=new Map();
      if(name==='search_by_price'){
        const quoteDeadline=Date.now()+45000;
        for(const p of candidates){
          if(Date.now()>quoteDeadline)break;
          try{const q=await this.guesty.quote({listingId:p.listing_id,...args});if(q&&q.currency===args.currency)prices.set(p.listing_id,q);}
          catch(e){if([401,403,429].includes(e.status))break;}
        }
        pricing={availableCount:candidates.length,pricedCount:prices.size,unverifiedCount:candidates.length-prices.size,currency:args.currency,basis:args.basis,minPrice:args.minPrice,maxPrice:args.maxPrice,source:'Guesty direct quotes; checkout must confirm the final rate and terms'};
        candidates=candidates.filter(p=>{const q=prices.get(p.listing_id);if(!q)return false;const amount=args.basis==='night'?q.nightlyAverage:q.total;return (args.minPrice===null||amount>=args.minPrice)&&(args.maxPrice===null||amount<=args.maxPrice);}).sort((a,b)=>prices.get(a.listing_id).total-prices.get(b.listing_id).total);
        // Long price searches finish with a fresh presentation timestamp; each quote retains its own time.
        checkedAt=new Date().toISOString();
      }
      return {totalMatches:candidates.length,availability:checkedAt?'available_per_guesty_search':'not_checked',checkedAt,
        ...(alternateDates?{alternateDates}:{}),
        ...(pricing?{pricing}:{}),
        ranking:'Editorial selection by explicit amenities after location, capacity, requested features and live availability filters. Not popularity, reviews, occupancy or a price ranking.',
        caveat:'No hold or quote. Booking engine must confirm channel restrictions, total price and house rules.',
        properties:candidates.map(p=>({...publicDetails(p),...(prices.has(p.listing_id)?{price:prices.get(p.listing_id)}:{}),
          description:{summary:JSON.parse(p.description_json||'{}').summary||''},
          amenities:JSON.parse(p.amenities_json||'[]').slice(0,30),
          ...(checkedAt?{bookingUrl:buildBookingLink(p,args,'en')}:{}),
        }))};
    }
    const p=rows.find(p=>p.listing_id===args.listingId);
    if(!p) throw new Error('La propiedad no está en el catálogo público verificado.');
    if(name==='property_policies'){let safe={};try{safe=await this.guesty.safeHouseRules?.(p.listing_id)||{};}catch{}return {listingId:p.listing_id,title:p.title,...propertyPolicies(p,loadPolicies(this.policiesPath),safe)};}
    if(name==='property_details') return {...publicDetails(p),policies:propertyPolicies(p,loadPolicies(this.policiesPath))};
    currentStay(args);
    const rule=minimumStay(args);if(rule&&!rule.eligible)return {availability:'minimum_stay_not_met',rule,instruction:'Do not create a booking link below the company minimum stay.'};
    return {url:buildBookingLink(p,args,args.language),title:p.title,availability:'not_checked',
      note:'Dates prefilled. Final availability and price are determined in the booking engine.'};
  }
}
