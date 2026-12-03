// Final guest-output boundary. Internal staff SMS payloads never pass through here.
export function containsDirectContact(value=''){
 const s=String(value);
 return /(?:tel:|mailto:|wa\.me\/|(?:api\.|web\.)?whatsapp\.com\/|[\w.+-]+@[\w.-]+\.[a-z]{2,})/i.test(s)||
  /(?:\+\d[\d ().-]{7,}\d|\b\d{10,15}\b|\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4})/.test(s)||
  /(?:llame|llamar|llamando|comuniquese|comuníquese|contacte|contactar|call|contact|phone).{0,70}(?:Aar[oó]n|reservas|reservations|reservations@|\bnumber\b|\bn[uú]mero\b)/i.test(s);
}
export function protectGuestContact(output,language='en'){
 const fallback=language==='es'?'Con gusto podemos coordinar la atención desde este chat. ¿Desea que le ayudemos a coordinar una llamada de nuestro equipo?':'We can arrange assistance right here in this chat. Would you like us to help arrange a callback from our team?';
 return output.map(item=>{
  let blocked=false;
  const inspect=value=>{if(!value||typeof value!=='object')return;for(const [key,v]of Object.entries(value)){
   if(['text','title','subtitle'].includes(key)&&typeof v==='string'&&containsDirectContact(v))blocked=true;
   if(key==='url'&&typeof v==='string'&&/^(?:tel:|mailto:)|^https?:\/\/(?:wa\.me|(?:api\.|web\.)?whatsapp\.com)\//i.test(v))blocked=true;
   if(typeof v==='object')inspect(v);
  }};inspect(item);
  return blocked?{text:fallback}:item;
 });
}
