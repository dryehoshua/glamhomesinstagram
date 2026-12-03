// A short operational summary, never the transcript or property access instructions.
export function handoffSummary(context={},history=[]){
 const issue={access:'incidencia de acceso',safety:'posible emergencia; priorizar atencion',cleanliness:'incidencia de limpieza',amenity:'incidencia de amenidad'}[context.supportCase?.type];
 const recent=history.filter(m=>m.role==='user').slice(-6).map(m=>m.content).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(!issue&&/\b(colaboracion|collaboration|influencer|promocion|promotion|canje)\b/.test(recent))return 'Motivo: propuesta de colaboracion/promocion; condiciones por confirmar con el cliente.';
 const parts=['Motivo: '+(issue||'solicitud de atencion humana')+'.'];const d=context.bookingDraft;
 if(/^\d{4}-\d{2}-\d{2}$/.test(d?.checkIn||'')&&/^\d{4}-\d{2}-\d{2}$/.test(d?.checkOut||''))parts.push('Fechas consultadas: '+d.checkIn+' a '+d.checkOut+'.');
 if(Number.isInteger(d?.guests)&&d.guests>0)parts.push('Huespedes: '+d.guests+'.');
 if(context.selected?.listingId===d?.listingId&&typeof context.selected?.title==='string')parts.push('Villa consultada: '+context.selected.title.replace(/[\p{C}\r\n]/gu,' ').slice(0,120)+'.');
 return parts.join(' ').slice(0,400);
}
