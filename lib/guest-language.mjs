const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function matchesDestination(p,destination){const q=norm(destination);if(!q)return true;const state=norm(p.state);return norm(p.city)===q||state===q||({az:'arizona',fl:'florida'}[q]===state)||({arizona:'az',florida:'fl'}[q]===state);}
export function dateLabel(date,language='en'){const d=new Date(date+'T12:00:00Z');return Number.isFinite(d.valueOf())?new Intl.DateTimeFormat(language==='es'?'es-MX':'en-US',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(d):date;}
export function stayLabel(checkIn,checkOut,language='en'){
 const a=new Date(checkIn+'T12:00:00Z'),b=new Date(checkOut+'T12:00:00Z');if(!Number.isFinite(a.valueOf())||!Number.isFinite(b.valueOf()))return '';
 if(language==='es'&&checkIn.slice(0,7)===checkOut.slice(0,7))return `${a.getUTCDate()} al ${b.getUTCDate()} de ${new Intl.DateTimeFormat('es-MX',{month:'long',timeZone:'UTC'}).format(a)} de ${a.getUTCFullYear()}`;
 return `${dateLabel(checkIn,language)} ${language==='es'?'al':'–'} ${dateLabel(checkOut,language)}`;
}
export function guestText(text,language='en'){return String(text||'').replace(/\b(\d{4}-\d{2}-\d{2})\s*[–→]\s*(\d{4}-\d{2}-\d{2})\b/g,(_,a,b)=>stayLabel(a,b,language)).replace(/(?<![\w/=])(\d{4}-\d{2}-\d{2})(?![\w&])/g,(_,d)=>dateLabel(d,language)).replace(/\bGuesty\b/gi,language==='es'?'nuestro sistema de reservas':'our booking system').replace(/\bView stay\b/g,language==='es'?'Ver estancia':'View stay').replace(/reservations@mexmia\.com|reservas@mexmia\.com/gi,'reservations@theglamhomes.com');}
export function yearNeedsConfirmation(text,context={},history=[]){
 const t=norm(text);if(/\b20\d{2}\b/.test(t)||/\b(same dates|mismas fechas|esas fechas|next month|next week|tomorrow|next year|proxim[oa] (?:mes|semana|ano)|manana)\b/.test(t))return false;
 const month=/\b(?:january|february|march|april|may|june|july|august|september|october|november|december|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\b/;
 if(!/\b\d{1,2}\b/.test(t)||!month.test(t))return false;
 return !context.yearConfirmed; // Date-only follow-ups may reuse a year already confirmed in this conversation.
}
