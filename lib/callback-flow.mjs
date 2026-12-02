import {requestsHuman} from './handoff.mjs';
import {validContactName,validContactPhone,personalAddress} from './contact-memory.mjs';
const normalized=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function callbackContact(text){
 const phoneMatch=text.match(/\+[1-9][\d ()-]{6,30}\d/),phone=phoneMatch?.[0].replace(/[ ()-]/g,'');
 const validPhone=phone&&/^\+[1-9]\d{7,14}$/.test(phone)?phone:null;
 let name=text.replace(phoneMatch?.[0]||/(?!) /,'').replace(/(?:mi (?:nombre|telefono|numero)(?: es)?|me llamo|my name is|my phone(?: number)? is|soy|i am)\s*[:,-]?\s*/gi,'').replace(/^[,;\s]+|[,;\s.]+$/g,'').trim();
 if(!/^[\p{L}][\p{L}\p{M}'’ .-]{1,79}$/u.test(name)||name.split(/\s+/).length>6||/\b(quiero|persona|humano|human|agent|speak|talk|equipo|correo|email|please|gracias|thanks|hello|hola|fotos|villa|llamada|telefono|numero|phone|call|yes|si|no|reservar|cancel|necesito|hablar|help|ayuda)\b/.test(normalized(name)))name=null;
 return {name,phone:validPhone};
}
// One helpful attempt, then notify on the second explicit request for a person.
export function callbackFlow(text,context={},language='en'){
 const es=language==='es',state={attempts:0,stage:'idle',...context.serviceRecovery},t=normalized(text);
 const knownName=validContactName(context.contact?.name)?context.contact.name:null;
 const knownPhone=validContactPhone(context.contact?.phone)?context.contact.phone:null;
 state.humanRequests??=state.stage==='assisting'?Math.min(state.attempts,1):0;
 if(/\b(cancel(?:ar)? (?:la )?(?:llamada|callback)|never mind|olvidelo|olvidalo|no (?:quiero|deseo) (?:la )?llamada|prefiero seguir)\b/.test(t))return {state:{attempts:state.attempts,stage:'idle'},reply:es?'De acuerdo, no solicitaré la llamada. ¿En qué puedo seguir ayudándole?':'Of course, I won’t request a call. How else can I help?'};
 const human=requestsHuman(text,context)||/\b(call me|llamenme|que me llamen|recibir una llamada|quiero una llamada)\b/.test(t);
 if(state.stage==='collecting'){
  const contact=callbackContact(text);state.name=contact.name||state.name||knownName;state.phone=contact.phone||state.phone||knownPhone;
  if(state.name&&state.phone)return {state:{...state,stage:'ready'},callback:{name:state.name,phone:state.phone},reply:es?'Gracias. He registrado su nombre y teléfono para solicitar que nuestro personal se comunique con usted vía telefónica.':'Thank you. I’ve recorded your name and phone number to request a call from our team.'};
  const name=personalAddress({...context,contact:{...context.contact,name:state.name||knownName}});
  return {state,reply:!state.name&&!state.phone?(es?`${name?name+', ':''}¿Me indica su nombre y el teléfono al que desea que le llamen, con clave de país (por ejemplo, +52)?`:`${name?name+', ':''}may I have your name and the phone number you would like us to call, including the country code (for example, +1)?`):!state.phone?(es?`Gracias${name?', '+name:''}. ¿Cuál es su teléfono con clave de país, empezando por +?`:`Thank you${name?', '+name:''}. What is your phone number, including the country code, starting with +?`):(es?'¿A nombre de quién registramos la solicitud de llamada?':'What name should I put on the callback request?')};
 }
 if(human){
  state.humanRequests++;state.attempts=state.humanRequests;
  if(state.humanRequests>=2){const contact=callbackContact(text);state.stage='collecting';state.name=contact.name||knownName;state.phone=contact.phone||knownPhone;return {...callbackFlow('',{...context,serviceRecovery:state},language),escalation:true};}
  state.stage='assisting';return {state,assist:true};
 }
 if(state.stage==='assisting'&&!/^(hola|hi|hello|thanks|gracias|menu)[.! ]*$/.test(t))return {state,assist:true};
 return {state};
}

export function recoveryFallback(history,context,language='en'){
 const es=language==='es',topic=normalized(history.filter(m=>m.role==='user').slice(-6).map(m=>m.content).join(' '));
 if(/\b(autos|carros|cars|vehicles|parking|estacionamiento)\b/.test(topic))return es?'También podemos ajustar la selección a sus necesidades de estacionamiento. ¿Necesita mantener el número de autos que indicó o podría reducirlo?':'We can also adjust the villa selection around your parking needs. Do you need to keep the number of cars you mentioned, or could it be reduced?';
 if(context.search?.filters?.checkIn)return es?'Podemos conservar sus fechas y revisar otras villas, o mantener su villa preferida y explorar fechas cercanas. ¿Qué alternativa le conviene más?':'We can keep your dates and review other villas, or keep your preferred villa and explore nearby dates. Which would work better for you?';
 return es?'Puedo revisar el punto pendiente o proponerle una alternativa concreta. ¿Qué necesita resolver para poder continuar?':'I can review the outstanding detail or suggest a specific alternative. What needs to be resolved before you can continue?';
}
