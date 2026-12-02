// Guest-facing total: accommodation and fees subtotal plus taxes. Never use host payout.
const blocked=value=>value===true||(value&&typeof value==='object'&&Object.values(value).some(blocked));
export function publicQuote(q,stay,now=Date.now()){
 if((q.unitTypeId!==stay.listingId&&q.unitId!==stay.listingId)||q.checkInDateLocalized!==stay.checkIn||q.checkOutDateLocalized!==stay.checkOut||q.guestsCount!==stay.guests)return null;
 const expires=Date.parse(q.expiresAt),nights=(Date.parse(stay.checkOut)-Date.parse(stay.checkIn))/86400000;
 if(!Number.isFinite(expires)||expires<=now||!Number.isInteger(nights)||nights<1)return null;
 const choices=(q.rates?.ratePlans||[]).flatMap(p=>{
  const m=p.money?.money;
  if(blocked(p.notApplicable)||p.ratePlan?.active===false||!m||!Number.isFinite(m.subTotalPrice)||!Number.isFinite(m.totalTaxes)||m.subTotalPrice<0||m.totalTaxes<0||!/^[A-Z]{3}$/.test(m.currency||''))return [];
  const total=Math.round((m.subTotalPrice+m.totalTaxes)*100)/100;if(total<=0)return [];
  return [{total,nightlyAverage:total/nights,currency:m.currency,nights,source:'Guesty direct quote',ratePlan:'Standard',cancellationPolicy:typeof p.ratePlan?.cancellationPolicy==='string'?p.ratePlan.cancellationPolicy:null,checkedAt:new Date(now).toISOString(),expiresAt:q.expiresAt,includes:'Fees and taxes supplied by this quote; optional extras are not included'}];
 });
 choices.sort((a,b)=>a.total-b.total);return choices.length?{...choices[0],rateOptions:choices.map(({total,nightlyAverage,currency,cancellationPolicy})=>({total,nightlyAverage,currency,cancellationPolicy}))}:null;
}
