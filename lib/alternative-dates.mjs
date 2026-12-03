import {validateStay} from './catalog.mjs';
import {minimumStay} from './stay-policy.mjs';
const DAY=86400000;
export const addDays=(date,n)=>new Date(Date.parse(date)+n*DAY).toISOString().slice(0,10);
export const stayNights=stay=>(Date.parse(stay.checkOut)-Date.parse(stay.checkIn))/DAY;
export function calendarDays(payload){
 const data=payload?.data??payload;const rows=Array.isArray(data?.days)?data.days:data?.days?.calendar??data?.calendar;
 if(!Array.isArray(rows))throw Error('Unrecognized Guesty calendar');
 const result=new Map();for(const d of rows){if(!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||result.has(d.date))throw Error('Invalid calendar dates');result.set(d.date,d);}return result;
}
function openNight(day){
 if(!day)return false;
 if(Number.isFinite(day.allotment))return day.allotment>0;
 if(typeof day.status==='string')return day.status==='available';
 // Optimized Guesty calendar represents blocks as boolean flags.
 return !!day.blocks&&typeof day.blocks==='object'&&!Array.isArray(day.blocks)&&Object.values(day.blocks).every(v=>v===false);
}
export async function nearestStays({guesty,listingId,original,nights,guests,windowDays=30,direction='either',earliestArrival=null,latestArrival=null,budget=null,today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}){
 validateStay(original);
 if(!/^[a-f0-9]{24}$/.test(listingId)||!Number.isInteger(nights)||nights<1||nights>60||!Number.isInteger(windowDays)||windowDays<1||windowDays>90||!['either','before','after'].includes(direction))throw Error('Invalid alternative-date search');
 for(const date of [earliestArrival,latestArrival].filter(Boolean))validateStay({checkIn:date,checkOut:addDays(date,1),guests});
 const start=[today,addDays(original.checkIn,direction==='after'?1:-windowDays),earliestArrival||''].sort().at(-1);
 const end=[addDays(original.checkIn,direction==='before'?-1:windowDays),latestArrival||'9999-12-31'].sort()[0];
 if(start>end)return {options:[],range:{start,end},complete:true,checked:0,nights,guests};
 const days=calendarDays(await guesty.get('/availability-pricing/api/calendar/listings/minified/'+listingId,{startDate:start,endDate:addDays(end,nights),view:'compact',includeAllotment:true}));
 const candidates=[];let complete=true;
 for(let checkIn=start;checkIn<=end;checkIn=addDays(checkIn,1)){
  if(checkIn===original.checkIn)continue;
  const checkOut=addDays(checkIn,nights),arrival=days.get(checkIn),departure=days.get(checkOut);
  if(minimumStay({checkIn,checkOut})?.eligible===false)continue;
  if(!arrival||!departure){complete=false;continue;}
  if(arrival.cta!==false||departure.ctd!==false||!Number.isFinite(arrival.minNights)||arrival.minNights>nights||(Number.isFinite(arrival.maxNights)&&arrival.maxNights<nights))continue;
  let open=true;for(let n=0;n<nights;n++){const day=days.get(addDays(checkIn,n));if(!day)complete=false;if(!openNight(day)){open=false;break;}}
  if(open)candidates.push({checkIn,checkOut,guests});
 }
 candidates.sort((a,b)=>Math.abs(Date.parse(a.checkIn)-Date.parse(original.checkIn))-Math.abs(Date.parse(b.checkIn)-Date.parse(original.checkIn))||a.checkIn.localeCompare(b.checkIn));
 const options=[];let checked=0;const deadline=Date.now()+40000;
 for(const stay of candidates){
  if(options.length===3)break;
  if(checked>=12||Date.now()>deadline){complete=false;break;}checked++;
  try{
   const available=await guesty.listings({available:JSON.stringify({checkIn:stay.checkIn,checkOut:stay.checkOut,minOccupancy:guests})});
   if(!available.some(p=>p._id===listingId))continue;
   let price=null;
   if(budget){price=await guesty.quote({listingId,...stay});if(!price||price.currency!==budget.currency){complete=false;continue;}const amount=budget.basis==='night'?price.nightlyAverage:price.total;if((budget.minPrice!=null&&amount<budget.minPrice)||(budget.maxPrice!=null&&amount>budget.maxPrice))continue;}
   options.push({...stay,...(price?{price}:{}),checkedAt:new Date().toISOString()});
  }catch{complete=false;break;}
 }
 return {options,range:{start,end},complete,checked,nights,guests,budgetApplied:!!budget};
}
