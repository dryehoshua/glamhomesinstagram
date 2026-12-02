const labels={firm:['firme','firm'],strict:['estricta','strict'],flexible:['flexible','flexible'],moderate:['moderada','moderate'],non_refundable:['no reembolsable','non-refundable'],nonRefundable:['no reembolsable','non-refundable']};
export function quoteSummary(property,language='en'){
 const es=language==='es',q=property.price;if(!q)return '';
 const money=n=>`${q.currency} ${new Intl.NumberFormat(es?'es-MX':'en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n)}`;
 const plans=(q.rateOptions?.length?q.rateOptions:[q]);const seen=new Set();const options=plans.filter(p=>{const k=JSON.stringify([p.total,p.cancellationPolicy]);if(seen.has(k))return false;seen.add(k);return true;}).slice(0,3);
 return `${property.title.split('|')[0].trim()}\n`+options.map((p,i)=>{const label=labels[p.cancellationPolicy]?.[es?0:1];return `${options.length>1?(es?'Opción ':'Option ')+(i+1)+': ':''}${money(p.total)} ${es?'total':'total'} · ${money(p.nightlyAverage)} ${es?'por noche en promedio':'average per night'}. ${es?'Cancelación':'Cancellation'}: ${label||(es?'condiciones por confirmar':'terms to be confirmed')}.`;}).join('\n');
}
