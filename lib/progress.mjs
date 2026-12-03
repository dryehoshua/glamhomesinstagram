import {brandText} from './brand-voice.mjs';
// Progress messages are sent only while work is still pending, once per inbound event.
export async function withProgress(operation,onSlow,delay=5000){
 let timer;
 const settled=Promise.resolve().then(operation).then(value=>({value}),error=>({error,failed:true}));
 try{
  const first=await Promise.race([settled,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),delay);})]);
  if(first===null)await onSlow();
  const result=first||await settled;
  if(result.failed)throw result.error;
  return result.value;
 }finally{clearTimeout(timer);}
}

export async function deliverProgress({event,inbox,client,language='en',kind='working',allowed=async()=>true,log=async()=>{}}){
 if(!await allowed())return;
 const previous=inbox.db.prepare("SELECT max(progress_at) AS latest,count(*) AS count FROM events WHERE sender=? AND progress_state='sent'").get(event.sender);if(previous.latest&&Date.now()-previous.latest<120000)return;
 const claimed=inbox.db.prepare("UPDATE events SET progress_state='sending' WHERE id=? AND state='generating' AND progress_state='none'").run(event.id);
 if(!claimed.changes)return;
 const es=language==='es';
 const variants=kind==='pricing'?(es?['Estoy comprobando los precios para esas fechas.','Estoy comparando las cotizaciones de las villas disponibles.','Permítame confirmar el total de su estancia.']:['I’m checking prices for those dates.','I’m comparing quotes for the available villas.','Let me confirm the total for your stay.']):kind==='availability'?(es?['Estoy consultando la disponibilidad para esas fechas.','Permítame comprobar qué villas tienen disponibilidad.','Estoy revisando la disponibilidad de su estancia.']:['I’m checking availability for those dates.','Let me see which villas are available.','I’m checking the available stays for you.']):(es?['Permítame confirmar ese detalle.','Estoy revisando la información de la villa.','Un momento, estoy comprobando su consulta.']:['Let me confirm that detail.','I’m reviewing the villa’s information.','One moment while I check that for you.']);
 const text=brandText(variants[previous.count%variants.length],language);
 try{
  const sent=await client.send(event.sender,{text});
  if(!sent.message_id){const e=Error('Progress delivery unconfirmed');e.uncertain=true;throw e;}
  inbox.db.prepare('INSERT OR IGNORE INTO sent_messages(id,sender) VALUES(?,?)').run(sent.message_id,event.sender);
  inbox.update(event.id,{progress_state:'sent',progress_at:Date.now()});
  await log('progress_accepted',{kind});
 }catch(e){
  if(e.uncertain){inbox.update(event.id,{state:'uncertain',progress_state:'uncertain',error:'Progress message delivery uncertain; review before continuing'});}
  else inbox.update(event.id,{progress_state:'skipped'});
  await log('progress_failed',{uncertain:!!e.uncertain,status:e.status,code:e.code});
 }
}
