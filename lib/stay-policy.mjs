// Company policy approved December 2026: occupied Friday OR Saturday night is a weekend stay.
export function minimumStay(stay){
 const start=Date.parse(stay.checkIn),end=Date.parse(stay.checkOut),nights=(end-start)/86400000;
 if(!Number.isInteger(nights)||nights<1||nights>365)return null;
 let weekend=false;
 for(let at=start;at<end;at+=86400000){const day=new Date(at).getUTCDay();if(day===5||day===6)weekend=true;}
 const minimumNights=weekend?3:2;
 return {minimumNights,nights,weekend,eligible:nights>=minimumNights};
}
export function minimumStayReply(rule,language='en'){
 return language==='es'?`Para esas fechas el mínimo es de ${rule.minimumNights} noches${rule.weekend?', porque la estancia incluye viernes o sábado por la noche':''}. Tendrías flexibilidad para agregar ${rule.minimumNights-rule.nights===1?'una noche':`${rule.minimumNights-rule.nights} noches`}${rule.weekend?' o considerar fechas entre semana':''}? Nos encantaría recibirte!`:`Those dates require at least ${rule.minimumNights} nights${rule.weekend?' because the stay includes a Friday or Saturday night':''}. Would you be able to add ${rule.minimumNights-rule.nights===1?'one night':`${rule.minimumNights-rule.nights} nights`}${rule.weekend?' or consider weekday dates':''}? We’d love to host you!`;
}
