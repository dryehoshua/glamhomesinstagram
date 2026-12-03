import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {requestsHuman,HandoffQueue} from '../lib/handoff.mjs';
import {generateReply} from '../lib/respond.mjs';import {Inbox} from '../lib/inbox.mjs';
import {protectGuestContact} from '../lib/guest-contact-policy.mjs';import {welcome} from '../lib/experience.mjs';

const model=async()=>Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Entiendo su consulta. Puedo revisar las reglas confirmadas de la villa; ¿qué necesita aclarar?'}]}]});
test('Spanish agent requests are recognized, including the exact client phrase',()=>{
 for(const t of ['Quiero comunicarme con un agente','Necesito un agente','Páseme con un representante','Quiero hablar con una agente','Could I speak with an agent?'])assert.equal(requestsHuman(t),true,t);
 for(const t of ['No quiero comunicarme con un agente','No necesito un asesor','La villa tiene una cancha?'])assert.equal(requestsHuman(t),false,t);
});
test('client sequence alerts both recipients on second request, adds contact without event questions, and deduplicates',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'glam-dec03-')),configPath=join(dir,'config.json');
 const recipients=['+525555550147','+525555550149'];
 writeFileSync(configPath,JSON.stringify({mode:'live',notificationAccount:'tester.aipeople',keepTesting:true,testingAccount:'tester.aipeople',sms:{enabled:true,recipients,testLabel:true}}));
 const inbox=new Inbox(':memory:'),posts=[];
 const q=new HandoffQueue(inbox.db,{configPath,accountUsername:'tester.aipeople',env:{TWILIO_ACCOUNT_SID:'AC'+'a'.repeat(32),TWILIO_API_KEY_SID:'SK'+'b'.repeat(32),TWILIO_API_KEY_SECRET:'fixture',TWILIO_FROM:'+12025550149'},fetchImpl:async(url,opts)=>{assert.equal(opts.method,'POST');posts.push(new URLSearchParams(opts.body));return Response.json({sid:'SM'+String(posts.length).padStart(32,'0'),status:'queued'});}});
 let context={language:'es'},history=[],at=Date.now();
 async function run(text,media='[]',remote=false){const r=await generateReply({event:{text,media,at:at++},context,history,core:{definitions:[]},apiKey:'test',fetchImpl:remote?model:()=>assert.fail('Must not call model')});context=r.context;history=r.history;return r;}
 try{
  const first=await run('Quiero comunicarme con un agente','[]',true);assert.equal(first.escalation,undefined);
  const second=await run('Quiero comunicarme con un agente');assert.equal(second.escalation,true);assert.match(second.output[0].text,/nombre.*teléfono/);
  const event={id:'second',sender:'123'};q.create(event,'human_requested');await q.notify(event.id);q.create(event,'human_requested');await q.notify(event.id);
  assert.equal(posts.length,2);assert.deepEqual(posts.map(p=>p.get('To')).sort(),recipients.sort());
  const contact=await run('Ana López, +52 55 5555 0147');assert.deepEqual(contact.callback,{name:'Ana López',phone:'+525555550147'});
  q.create({id:'contact',sender:'123'},'callback_requested',contact.callback,{parentId:event.id});await q.notify('contact');
  assert.equal(posts.length,4);for(const p of posts.slice(2))assert.match(p.get('Body'),/Llamar: \+525555550147/);
  assert.match(q.reply('contact','es'),/contacto con usted lo antes posible/);assert.doesNotMatch(q.reply('contact','es'),/305|Aar[oó]n|SMS/);
  // Server returns to idle while testing; Meta then emits a companion contact card.
  context.serviceRecovery={stage:'idle',lastHandoffRequestId:'contact'};
  const companion=await run('','["template"]');assert.deepEqual(companion.output,[]);assert.equal(companion.callback,undefined);assert.equal(posts.length,4);
 }finally{inbox.close();rmSync(dir,{recursive:true,force:true});}
});
test('direct contact redirects are removed from generated text and buttons but booking links survive',()=>{
 const unsafe=[{text:'Puede llamar a Reservas al +1 305-570-9840.'},{text:'Call Aaron directly at 305.570.9840.'},{text:'Escriba a team@example.com'},{message:{attachment:{type:'template',payload:{elements:[{title:'Call',buttons:[{type:'web_url',title:'Call',url:'tel:+13055709840'}]}]}}}}];
 for(const out of protectGuestContact(unsafe,'es')){assert.match(out.text,/desde este chat/);assert.doesNotMatch(JSON.stringify(out),/305|Aar[oó]n|example.com/);}
 const safe=[{text:'Son 8 noches para 12 huéspedes. Total: USD 18,000.'},{message:{attachment:{payload:{elements:[{title:'Villa',default_action:{url:'https://theglamhomes.guestybookings.com/en/properties/'+'a'.repeat(24)+'?checkIn=2027-05-07'}}]}}}}];
 assert.deepEqual(protectGuestContact(safe),safe);
});
test('unconfirmed handoff never tells guest to call an external number',()=>{
 const inbox=new Inbox(':memory:');try{const q=new HandoffQueue(inbox.db,{configPath:'/nonexistent'});q.create({id:'pending',sender:'123'});for(const lang of ['en','es'])assert.doesNotMatch(q.reply('pending',lang),/\+1|305|9840|Aar[oó]n/);}finally{inbox.close();}
});
test('contact pair is remembered outside collection and only immediate template companions are suppressed',async()=>{
 let r=await generateReply({event:{text:'Ana López, +52 55 5555 0147',at:10000},context:{language:'es'},history:[],core:{definitions:[]},apiKey:'test',fetchImpl:model});assert.equal(r.context.contact.name,'Ana López');
 const c=await generateReply({event:{text:'',media:'["template"]',at:10404},context:r.context,history:r.history,core:{definitions:[]},fetchImpl:()=>assert.fail('Contact companion')});assert.deepEqual(c.output,[]);
});
test('welcome is warm with a single discreet emoji and still identifies the virtual concierge',()=>{
 for(const lang of ['en','es']){const t=welcome(lang).text;assert.equal((t.match(/🏡/gu)||[]).length,1);assert.match(t,/virtual/);}
});
test('returning guest with an unresolved human request keeps escalation and known contact',async()=>{
 const context={language:'es',lastInboundAt:Date.now()-3600000,contact:{name:'Ana López',phone:'+525555550147'},serviceRecovery:{stage:'assisting',humanRequests:1,attempts:1}};
 const r=await generateReply({event:{text:'Quiero comunicarme con un agente',at:Date.now()},context,history:[{role:'user',content:'Quiero comunicarme con un agente'}],core:{definitions:[]},fetchImpl:()=>assert.fail('Returning escalation must be deterministic')});
 assert.equal(r.escalation,true);assert.deepEqual(r.callback,context.contact);
});
