import {callbackFlow,callbackContact,recoveryFallback} from './callback-flow.mjs';
import {isContactCardCompanion,personalAddress} from './contact-memory.mjs';
import {guestText,yearNeedsConfirmation} from './guest-language.mjs';
import {GlamAssistant} from './assistant.mjs';
import {ConciergeExperience,messageLanguage,navigationAction,welcome,menuReplies,sessionNavigation} from './experience.mjs';
import {inspirationMessage} from './inspiration.mjs';
import {protectGuestContact} from './guest-contact-policy.mjs';
import {applyBrandVoice} from './brand-voice.mjs';
import {brandFaq,supportIncident} from './brand-faq.mjs';

export function defersDates(text=''){
 const t=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[’']/g,"'");
 return /(?:decide|choose|pick|confirm).{0,25}later.{0,15}(?:days|dates)|(?:decide|choose|pick|confirm).{0,25}(?:days|dates).{0,20}later|without (?:dates|committing to dates)|(?:sin fechas|fechas despues|despues.{0,20}fechas|luego.{0,20}fechas)/.test(t);
}
export function requestsCardsAgain(text=''){
 return /^(?:i (?:can['’]?t|cannot|can not) see(?: anything| (?:the )?(?:options|cards|villas))?|(?:please )?(?:show|send|resend)(?: me)? (?:the )?(?:cards|carousel|options)(?: again)?|no (?:veo|cargan|aparecen)(?: nada| las (?:opciones|tarjetas))?)[.!?\s]*$/i.test(text.trim());
}

export async function generateReply({event,history=[],context={},core,photos,root,accountId,apiKey,model,fetchImpl}){
 if(isContactCardCompanion(event,context))return {output:[],history,context:{...context,lastInboundAt:Number(event.at||event.timestamp)},usage:{requests:0,input_tokens:0,output_tokens:0,total_tokens:0}};
 const explicit=callbackContact(event.text||'');
 const pairedContact=!!explicit.name&&!!explicit.phone;
 const ownName=pairedContact||/\b(me llamo|mi nombre es|my name is)\b/i.test(event.text||'');
 const ownPhone=pairedContact||/^\s*\+[\d ()-]+\s*$/.test(event.text||'')||/\b(mi (?:numero|número|teléfono|telefono)|my (?:phone|number))\b/i.test(event.text||'');
 if((ownName&&explicit.name)||(ownPhone&&explicit.phone))context={...context,contact:{...context.contact,...(ownName&&explicit.name?{name:explicit.name}:{}),...(ownPhone&&explicit.phone?{phone:explicit.phone}:{})}};
 if(ownPhone&&explicit.phone)context={...context,lastContactPhoneAt:Number(event.at||event.timestamp)||Date.now()};
 const language=messageLanguage(event.text,context.language||'en'),es=language==='es';
 const exp=new ConciergeExperience({core,photos,context,language,accountId});
 // An idle session must not erase an outstanding request for a person.
 const incident=supportIncident(event.text);
 const newIncident=incident&&(exp.context.supportCase?.type!==incident||Date.now()-(exp.context.supportCase?.openedAt||0)>86400000);
 if(newIncident){exp.context.supportCase={type:incident,openedAt:Date.now()};exp.context.serviceRecovery={...exp.context.serviceRecovery,stage:'collecting',name:null,phone:null};}
 const recovery=callbackFlow(newIncident?'':event.text,exp.context,language);
 if(newIncident){recovery.escalation=true;recovery.supportIssue=incident;}
 exp.context.serviceRecovery=recovery.state;
 if(['collecting','ready'].includes(recovery.state.stage)){
  exp.context.contact={...exp.context.contact,...(recovery.state.name?{name:recovery.state.name}:{}),...(recovery.state.phone?{phone:recovery.state.phone}:{})};
  if(callbackContact(event.text).phone)exp.context.lastContactPhoneAt=Number(event.at||event.timestamp)||Date.now();
 }
 let action=navigationAction(event.text,event.quick_reply,history);
 const selection=/^GH_SELECT_V1:([a-f0-9]{24})$/.exec(event.quick_reply||'');
 if(selection)action='selection';
 if(!action&&requestsCardsAgain(event.text))action='redisplay';
 // The explicit Featured menu starts discovery; an ordinary dated query keeps its search.
 if(defersDates(event.text)||action==='featured'){
  const filters=exp.context.search?.filters;
  exp.context.search=null;delete exp.context.bookingDraft;delete exp.context.pendingAlternativeDates;delete exp.context.dateOptions;delete exp.context.alternateDates;delete exp.context.pendingMinimumStay;
  exp.context.discovery={destination:filters?.destination??exp.context.discovery?.destination??'Miami'};
 }
 if(/\b20\d{2}\b/.test(event.text)){exp.context.yearConfirmed=true;exp.context.pendingYear=false;}
 const askYear=yearNeedsConfirmation(event.text,exp.context,history);
 const session=sessionNavigation(event,context,history);
 exp.session={reopened:session.reopened,menuAction:action};
 let reply,output,usage={requests:0,input_tokens:0,output_tokens:0,total_tokens:0},nextHistory;
 let invalidSelection=false;
 if(selection){
  const p=core.catalog.published().find(p=>p.listing_id===selection[1]);
  if(p&&(context.lastCards||[]).some(c=>c.listingId===p.listing_id))await exp.execute('property_details',{listingId:p.listing_id});
  else invalidSelection=true;
 }
 const faq=brandFaq(event.text,exp.context,language);
 if(recovery.reply){reply=(newIncident?(es?'Lamento mucho lo ocurrido. Vamos a ayudarte con esto. ':'I’m sorry this happened. Let’s get you some help. '):'')+recovery.reply;
  if(newIncident&&incident==='safety')reply=(es?'Si hay peligro inmediato, ponte a salvo y contacta a los servicios de emergencia locales. ':'If there is immediate danger, move to safety and contact local emergency services. ')+reply;
 }
 else if(askYear){exp.context.pendingYear=true;reply=es?'¿Para qué año desea reservar esas fechas?':'Which year would you like to book those dates for?';}
 else if(faq){reply=faq;}
 else if(invalidSelection)reply=es?'Esa selección ya no corresponde a las opciones actuales. Puede escribir «Villas destacadas» para ver la selección actualizada.':'That selection is no longer among the current options. Please choose Featured Villas to see the updated selection.';
 else if(exp.context.pendingAlternativeDates&&/^(?:yes|yes please|sure|same duration|same nights|si|si por favor|mismas noches|misma duracion)[.!\s]*$/i.test(event.text.normalize('NFD').replace(/[\u0300-\u036f]/g,''))){
  const pending=exp.context.pendingAlternativeDates;if(exp.context.selected?.listingId===pending.listingId){const {listingId,...args}=pending;await exp.execute('find_alternative_dates',{...args,durationConfirmed:true});reply='';}else reply=es?'¿Para cuál villa desea que busque otras fechas?':'Which villa would you like alternative dates for?';
 }
 else if(action==='menu'){output=[welcome(language,{returning:session.returning,address:personalAddress(exp.context)})];reply=output[0].text;exp.context.menuShown=true;}
 else if(action==='about')reply=es?'Glam Homes es una empresa familiar fundada en 2019, especializada en alquiler de villas en Miami y el sur de Florida. Le ayudamos a elegir una casa que encaje con su forma de disfrutar la estancia. ¿Qué tiene en mente para su próximo viaje?':'Glam Homes is a family business founded in 2019, specializing in vacation villas in Miami and South Florida. We help you find a home that fits the way you want to spend your stay. What do you have in mind for your next trip?';
 else if(action==='reservation')reply=es?'Con gusto le orientaré sobre su reserva. ¿Necesita información para su llegada o ayuda con alguna solicitud para su estancia?':'I’d be happy to help with your stay. Do you need arrival information or help with a request about your booking?';
 else if(action==='stay')reply=es?'Puedo orientarle sobre horarios de llegada y salida, características de las villas y cómo reservar. ¿Qué le gustaría saber para preparar su estancia?':'I can help with check-in and check-out times, villa features, and how to book. What would you like to know as you plan your stay?';
 else if(action==='other')reply=es?'Con gusto. ¿En qué puedo ayudarle?':'Of course. How may I assist you?';
 else if(action==='inspire'){
  const media=await inspirationMessage(root,accountId,photos);
  reply=es?'¿Qué es más importante para su estancia: los espacios exteriores, las actividades o la ubicación?':'What matters most for your stay: outdoor spaces, activities, or location?';
  output=[media,{text:reply}];exp.context.inspirationSent=true;
 }
 else if(action==='villa'&&!exp.context.selected)reply=es?'¿Sobre qué villa desea información? Puede indicarme su nombre o su posición entre las opciones anteriores.':'Which villa would you like to know about? You can share its name or its position among the previous options.';
 else if(action==='redisplay'){
  const saved=exp.context.search;
  if(saved){
   if(saved.toolName==='browse_properties')await exp.execute('browse_properties',{destination:saved.filters.destination,amenities:saved.filters.amenities});
   else await exp.execute(saved.toolName||'search_properties',{...saved.filters,optionCount:5});
  }else await exp.execute('featured_properties',{destination:exp.context.discovery?.destination??'Miami'});
  reply=exp.messages.length?(es?'Le comparto las tarjetas para que pueda explorar cada villa. ¿Cuál le interesa?':'Here are the villa cards to explore. Which one interests you?'):(es?'No encontré opciones con los filtros actuales. ¿Qué preferiría ajustar?':'There are no matches for the current filters. What would you like to adjust?');
 }
 else if(action==='featured'){
  const featured=await exp.execute('featured_properties',{destination:exp.context.discovery?.destination??'Miami'});
  reply=featured.properties.length?(es?'Descubra esta selección para su próxima estancia. Pulse «Elegir villa» en la que más le guste y revisaremos las fechas.':'Explore this selection for your next stay. Tap Choose villa on your favorite and we’ll check your dates.'):(es?'No encontré villas publicadas que coincidan con esta selección. ¿Desea que revise las opciones de Miami?':'I couldn’t find published villas matching this selection. Would you like to explore the Miami options?');
 }else if(exp.context.search&&/^(?:please\s+)?(?:more(?: options| villas)?|all(?: options| villas)?|show (?:me )?(?:all|more)(?: options| villas)?|mas(?: opciones| villas)?|todas(?: las opciones| las villas)?)[.!?\s]*$/i.test(event.text.normalize('NFD').replace(/[\u0300-\u036f]/g,''))){
  await exp.execute('more_properties',{});reply=exp.searchPresentation.count?(es?'¿Hay alguna que le gustaría conocer mejor?':'Is there one you would like to explore?'):'';
 }else{
  const assistant=new GlamAssistant({apiKey,model,tools:exp,history,context:exp.modelContext(),...(fetchImpl?{fetchImpl}:{})});
  reply=await assistant.reply(event.text||'[El cliente envió multimedia sin texto. Pida brevemente qué desea consultar; no afirme haber analizado el archivo.]');usage=assistant.usage;nextHistory=assistant.snapshot();
 }
 output||=exp.finish(reply);
 const mayOfferEmail=(context.serviceRecovery?.attempts||0)>=2&&/\b(correo|email|e-mail)\b/i.test(event.text);
 {for(const item of output){if(item.text&&((!mayOfferEmail&&/@[a-z0-9.-]+\.[a-z]{2,}/i.test(item.text))||(recovery.assist&&/(?:contact|llam|call).{0,60}\+?1[ -]?305/i.test(item.text)))){item.text=es?'Quiero ayudarle a resolver su consulta aquí. ¿Qué necesita que revisemos en particular?':'I’d like to help resolve your question here. What would you like me to review specifically?';}}}
 if(recovery.assist){for(const item of output){if(item.text&&/(?:nombre.{0,100}tel[eé]fono|name.{0,100}phone|atenci[oó]n humana.{0,80}llamada|no puedo.{0,80}llamada|team.{0,80}call)/i.test(item.text))item.text=recoveryFallback(history,exp.context,language);}}
 const localize=value=>{if(!value||typeof value!=='object')return;for(const [key,item]of Object.entries(value)){if(['text','subtitle','title'].includes(key)&&typeof item==='string')value[key]=guestText(item,language);else if(typeof item==='object')localize(item);}};for(const item of output)localize(item);
 output=protectGuestContact(output,language);
 applyBrandVoice(output,language);
 // A new visit never clears history or interrupts a direct answer. Photo-only galleries stay photo-only.
 if(action!=='menu'&&!exp.gallery&&(session.reopened||['about','reservation','stay','other'].includes(action))){
  const last=output.at(-1),message=last?.message||last;
  if(message?.text)message.quick_replies=menuReplies(language);
  else output.push({text:es?'Puede elegir otra opción del menú o continuar escribiéndome.':'Choose another option below, or tell me what you have in mind.',quick_replies:menuReplies(language)});
  exp.context.menuShown=true;
 }
 const deliveredText=output.filter(m=>m.text).map(m=>m.text).join(' ');exp.context.pendingHumanOffer=/(?:confirm.{0,70}(?:equipo|team)|(?:equipo|team).{0,70}confirm|coordinar una llamada|arrange a callback)/i.test(deliveredText)&&/[?¿]/.test(deliveredText);
 exp.context.lastInboundAt=session.at;
 nextHistory||=[...history,{role:'user',content:event.text},{role:'assistant',content:reply}].slice(-24);
 nextHistory.at(-1).content=output.filter(m=>m.text).map(m=>m.text).join('\n');
 if(exp.gallery)nextHistory.at(-1).content=(es?'Galería de fotos: ':'Photo gallery: ')+(exp.galleryTitle||exp.context.selected?.title||'');
 else if(exp.context.lastCards?.length&&exp.messages.length)nextHistory.at(-1).content+='\n'+exp.context.lastCards.map((p,i)=>`${i+1}. ${p.title} [${p.listingId}]`).join('\n');
 return {output,history:nextHistory,context:exp.context,usage,...(recovery.escalation?{escalation:true}:{}),...(recovery.supportIssue?{supportIssue:recovery.supportIssue,supportIntro:incident==='safety'?(es?'Si hay peligro inmediato, ponte a salvo y contacta a los servicios de emergencia locales. ':'If there is immediate danger, move to safety and contact local emergency services. '):(es?'Lamento mucho lo ocurrido. ':'I’m sorry this happened. ')}:{}),...(recovery.callback?{callback:recovery.callback}:{})};
}
