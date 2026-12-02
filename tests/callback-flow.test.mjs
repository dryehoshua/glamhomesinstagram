import test from 'node:test';import assert from 'node:assert/strict';import {callbackFlow,callbackContact} from '../lib/callback-flow.mjs';import {generateReply} from '../lib/respond.mjs';import {Inbox} from '../lib/inbox.mjs';import {HandoffQueue} from '../lib/handoff.mjs';import {emailPayload} from '../lib/handoff-email.mjs';
const mock=async()=>Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Puedo revisar las opciones para su estancia. ¿Qué necesita resolver?'}]}]});
test('second human request raises an immediate alert before contact collection',async()=>{
 let state={context:{},history:[]};const run=async(text,expectModel)=>{const r=await generateReply({event:{text},...state,core:{definitions:[]},apiKey:'test',fetchImpl:expectModel?mock:()=>assert.fail('Contact collection must be local')});state={context:r.context,history:r.history};return r;};
 for(let i=1;i<=1;i++){const r=await run('Quiero hablar con una persona',true);assert.equal(r.context.serviceRecovery.attempts,i);assert.equal(r.callback,undefined);assert.ok(!/@|\+1 305/.test(JSON.stringify(r.output)));}
 const second=await run('Insisto, quiero hablar con una persona',false);assert.equal(second.escalation,true);assert.equal(second.context.serviceRecovery.humanRequests,2);assert.match(second.output[0].text,/nombre.*teléfono.*clave de país/);assert.equal(second.callback,undefined);
 assert.match((await run('Me llamo Juan Pérez',false)).output[0].text,/teléfono.*clave de país/);
 assert.equal((await run('5551234567',false)).callback,undefined);
 const final=await run('+52 (55) 5123-4567',false);assert.deepEqual(final.callback,{name:'Juan Pérez',phone:'+525551234567'});assert.equal(final.context.serviceRecovery.stage,'ready');
});
test('greetings do not count as resolution attempts and refusing a call stops collection',()=>{
 let state=callbackFlow('Quiero hablar con una persona',{},'es').state;state=callbackFlow('Hola',{serviceRecovery:state},'es').state;assert.equal(state.attempts,1);state=callbackFlow('No hay espacio para nuestros autos',{serviceRecovery:state},'es').state;assert.equal(state.attempts,1);const ask=callbackFlow('Quiero hablar con una persona',{serviceRecovery:state},'es');assert.equal(ask.state.stage,'collecting');const cancel=callbackFlow('No quiero llamada',{serviceRecovery:ask.state},'es');assert.equal(cancel.state.stage,'idle');assert.equal(cancel.callback,undefined);
});
test('contact parsing rejects incomplete numbers and human demands as names and keeps conversations separate',()=>{
 assert.deepEqual(callbackContact('Ana López, +1 305 555 0123'),{name:'Ana López',phone:'+13055550123'});assert.equal(callbackContact('human agent').name,null);assert.equal(callbackContact('quiero una persona').name,null);assert.equal(callbackContact('3055550123').phone,null);assert.equal(callbackContact('+00000').phone,null);assert.equal(callbackContact('+123456789012345678').phone,null);
 const a=callbackFlow('Ana López',{serviceRecovery:{stage:'collecting',attempts:2}},'es');const b=callbackFlow('+1 305 555 0123',{serviceRecovery:{stage:'collecting',attempts:2}},'es');assert.equal(a.state.name,'Ana López');assert.equal(b.state.name,null);assert.equal(b.callback,undefined);
});
test('callback name and international number persist once and are included in staff email without entire conversation',()=>{
 const inbox=new Inbox(':memory:');try{const q=new HandoffQueue(inbox.db,{configPath:'/nonexistent'});q.create({id:'e',sender:'123'},'callback_requested',{name:'Ana López',phone:'+13055550123'});q.create({id:'e',sender:'123'},'callback_requested',{name:'Other',phone:'+525551234567'});const r=q.get('e');assert.equal(r.callback_name,'Ana López');assert.match(q.reply('e','es'),/aviso.*pendiente/);assert.ok(!q.reply('e','es').includes('@'));
 const mail=emailPayload({emailTo:'team@example.com',emailFrom:'bot@example.com'},r,{HANDOFF_SMTP_HOST:'smtp.example.com',HANDOFF_SMTP_USER:'test',HANDOFF_SMTP_PASSWORD:'fake'});assert.match(mail.text,/Ana López/);assert.match(mail.text,/\+13055550123/);assert.equal(mail.to,'team@example.com');assert.throws(()=>q.create({id:'x',sender:'123'},'callback_requested',{name:'Ana',phone:'3055550123'}));}finally{inbox.close();}
});
test('second explicit human request bypasses the model and asks for callback details immediately',async()=>{
 const r=await generateReply({event:{text:'Prefiero hablar con alguien del equipo',at:Date.now()},context:{language:'es',lastInboundAt:Date.now(),serviceRecovery:{stage:'assisting',attempts:1}},history:[{role:'user',content:'Necesitamos siete autos en Casa Oasis.'}],core:{definitions:[]},apiKey:'test',fetchImpl:async()=>Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Para solicitar una llamada, indíqueme su nombre y teléfono.'}]}]})});assert.equal(r.callback,undefined);assert.equal(r.context.serviceRecovery.stage,'collecting');assert.equal(r.escalation,true);assert.match(r.output[0].text,/nombre.*teléfono/);assert.equal(r.history.at(-1).content,r.output[0].text);
});

test('contact update email links to the original alert and includes the approved summary',()=>{
 const config={emailTo:'team@example.com',emailFrom:'bot@example.com'},env={HANDOFF_SMTP_HOST:'smtp.example.com',HANDOFF_SMTP_USER:'test',HANDOFF_SMTP_PASSWORD:'test'};
 const p=emailPayload(config,{id:'details',parent_request_id:'early',sender:'123',reason:'callback_requested',callback_name:'Ana',callback_phone:'+12025550149',staff_summary:'Propuesta de colaboracion.'},env);
 assert.match(p.text,/Actualización de datos/);assert.match(p.text,/Referencia: early/);assert.match(p.text,/Propuesta de colaboracion/);assert.match(p.text,/Ana/);
});
