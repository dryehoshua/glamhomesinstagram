import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {HandoffQueue} from '../lib/handoff.mjs';

const env={TWILIO_ACCOUNT_SID:'AC'+'1'.repeat(32),TWILIO_API_KEY_SID:'SK'+'2'.repeat(32),TWILIO_API_KEY_SECRET:'test-only',TWILIO_FROM:'+12025550148'};
const live={mode:'live',sms:{enabled:true,to:'+525555550147'}};
const messageSid='SM'+'4'.repeat(32);
function setup(config=live,fetchImpl=()=>assert.fail('Unexpected send')){
 const dir=mkdtempSync(tmpdir()+'/gh-sms-queue-'),configPath=dir+'/config.json',db=new DatabaseSync(':memory:');
 const save=c=>writeFileSync(configPath,JSON.stringify(c));save(config);
 const q=new HandoffQueue(db,{configPath,env,fetchImpl,accountUsername:'tester.aipeople'});
 const create=(id='a')=>q.create({id,sender:'123'},'callback_requested',{name:'Test Guest',phone:'+12025550149'});
 return {db,q,save,create,configPath,close(){db.close();rmSync(dir,{recursive:true,force:true});}};
}

test('concurrent duplicate notifications send one SMS, then lookup delivery without resending',async()=>{
 let posts=0,gets=0;
 const s=setup(live,async(_,o)=>{if(o.method==='POST'){posts++;return Response.json({sid:messageSid,status:'queued'});}gets++;return Response.json({sid:messageSid,status:'delivered'});});
 try{
 s.create();s.create();await Promise.all([s.q.notify('a'),s.q.notify('a')]);assert.equal(posts,1);
 assert.equal(s.q.sms.get('a').state,'accepted');assert.doesNotMatch(s.q.reply('a','es'),/He avisado/);
 s.db.prepare("UPDATE human_sms_delivery_targets SET next_at=0").run();await s.q.flush();
 assert.equal(gets,1);assert.equal(posts,1);assert.equal(s.q.sms.get('a').state,'delivered');assert.match(s.q.reply('a','es'),/Nuestro equipo se pondrá en contacto/);
 await s.q.flush();assert.equal(posts,1);
 }finally{s.close();}
});

test('successful primary alert is not resent when SMS throttles and retries independently',async()=>{
 let primary=0,sms=0;const config={...live,webhookUrl:'https://notification.example/send'};
 const s=setup(config,async(url)=>{if(url.includes('notification.example')){primary++;return new Response('',{status:202});}sms++;return sms===1?new Response('',{status:429}):Response.json({sid:messageSid,status:'queued'});});
 try{s.create();await s.q.notify('a');assert.equal(s.q.get('a').state,'notified');assert.equal(s.q.sms.get('a').state,'pending');
 s.db.prepare('UPDATE human_sms_delivery_targets SET next_at=0').run();await s.q.flush();assert.equal(sms,2);assert.equal(primary,1);
 }finally{s.close();}
});

test('uncertain SMS send is never automatically retried, including restart',async()=>{
 let calls=0;const s=setup(live,async()=>{calls++;throw Error('network timeout');});
 try{s.create();await s.q.notify('a');assert.equal(s.q.sms.get('a').state,'uncertain');
 const restarted=new HandoffQueue(s.db,{configPath:s.configPath,env,fetchImpl:()=>assert.fail('Must not retry')});await restarted.flush();assert.equal(calls,1);
 s.create('interrupted');s.db.prepare("UPDATE human_sms_delivery_targets SET state='sending' WHERE request_id='interrupted'").run();
 const again=new HandoffQueue(s.db,{configPath:s.configPath,env,fetchImpl:()=>assert.fail('Must not retry')});assert.equal(again.sms.get('interrupted').state,'uncertain');await again.flush();
 }finally{s.close();}
});

test('demo callbacks and historic disabled callbacks cannot be delivered when SMS later activates',async()=>{
 const s=setup({...live,mode:'demo',demoAccount:'tester.aipeople'});
 try{s.create();assert.equal(s.q.get('a').state,'simulated');assert.equal(s.q.sms.get('a'),undefined);s.save(live);s.create();await s.q.flush();assert.equal(s.q.sms.get('a'),undefined);
 s.save({...live,sms:{...live.sms,enabled:false}});s.create('old');s.save(live);s.create('old');await s.q.flush();assert.equal(s.q.sms.get('old'),undefined);
 }finally{s.close();}
});

test('pending SMS switched to demo is suppressed permanently and recipient is snapshotted',async()=>{
 const s=setup();try{s.create();s.save({...live,sms:{enabled:true,to:'+525555550150'}});assert.equal(s.q.sms.get('a').destination,live.sms.to);
 s.save({...live,mode:'demo',demoAccount:'tester.aipeople'});await s.q.flush();assert.equal(s.q.sms.get('a').state,'simulated');s.save(live);await s.q.flush();
 }finally{s.close();}
});

test('disabled SMS does not send and delivery lookup failure never creates a second SMS',async()=>{
 let posts=0;const s=setup(live,async(_,o)=>{if(o.method==='POST'){posts++;return Response.json({sid:messageSid,status:'queued'});}throw Error('poll failed');});
 try{s.create();s.save({...live,sms:{...live.sms,enabled:false}});await s.q.notify('a');assert.equal(posts,0);
 s.save(live);await s.q.notify('a');s.db.prepare('UPDATE human_sms_delivery_targets SET next_at=0').run();await s.q.flush();assert.equal(posts,1);assert.equal(s.q.sms.get('a').state,'accepted');
 }finally{s.close();}
});

test('terminal SMS failure is tracked without claiming delivery or retrying',async()=>{
 const s=setup(live,async(_,o)=>Response.json({sid:messageSid,status:o.method==='POST'?'queued':'undelivered'}));
 try{s.create();await s.q.notify('a');s.db.prepare('UPDATE human_sms_delivery_targets SET next_at=0').run();await s.q.flush();assert.equal(s.q.sms.get('a').state,'failed');assert.doesNotMatch(s.q.reply('a','es'),/He avisado/);}
 finally{s.close();}
});

test('early human alert sends without phone, keeps collection open and links a later contact update',async()=>{
 const bodies=[];const s=setup(live,async(_,o)=>{bodies.push(new URLSearchParams(o.body).get('Body'));return Response.json({sid:messageSid,status:'queued'});});
 try{
 s.q.create({id:'early',sender:'123'},'human_requested',null,{summary:'Motivo: propuesta de colaboracion.'});
 await s.q.notify('early');assert.equal(bodies.length,1);assert.equal(s.q.shouldPause('early'),false);
 assert.match(bodies[0],/pendientes de recopilar/);assert.match(bodies[0],/colaboracion/);
 s.q.create({id:'details',sender:'123'},'callback_requested',{name:'Test Guest',phone:'+12025550149'},{parentId:'early',summary:'Motivo: propuesta de colaboracion.'});
 await s.q.notify('details');assert.equal(bodies.length,2);assert.equal(s.q.shouldPause('details'),true);
 assert.match(bodies[1],/datos de contacto actualizados/);
 assert.equal(bodies[0].match(/Ref: (\w+)/)[1],bodies[1].match(/Ref: (\w+)/)[1]);
 await s.q.notify('early');await s.q.notify('details');assert.equal(bodies.length,2);
 }finally{s.close();}
});

test('two recipients each get one copy and only a throttled recipient is retried',async()=>{
 const first='+525555550147',second='+525555550150',counts=new Map();
 const s=setup({mode:'live',sms:{enabled:true,testLabel:true,recipients:[first,second,first]}},async(_,o)=>{
  assert.match(new URLSearchParams(o.body).get('Body'),/^PRUEBA - /);
  const to=new URLSearchParams(o.body).get('To');counts.set(to,(counts.get(to)||0)+1);
  if(to===second&&counts.get(to)===1)return new Response('',{status:429});
  return Response.json({sid:'SM'+(to===first?'1':'2').repeat(32),status:'queued'});
 });
 try{s.create();s.create();await Promise.all([s.q.notify('a'),s.q.notify('a')]);
 assert.equal(s.q.sms.all('a').length,2);assert.equal(counts.get(first),1);assert.equal(counts.get(second),1);
 assert.equal(s.q.sms.get('a',first).state,'accepted');assert.equal(s.q.sms.get('a',second).state,'pending');
 s.db.prepare("UPDATE human_sms_delivery_targets SET next_at=0 WHERE state='pending'").run();await s.q.flush();
 assert.equal(counts.get(first),1);assert.equal(counts.get(second),2);
 }finally{s.close();}
});

test('an uncertain recipient does not prevent the other recipient receiving its copy',async()=>{
 const a='+525555550147',b='+525555550150';let calls=0;
 const s=setup({mode:'live',sms:{enabled:true,recipients:[a,b]}},async(_,o)=>{calls++;if(new URLSearchParams(o.body).get('To')===a)throw Error('timeout');return Response.json({sid:messageSid,status:'delivered'});});
 try{s.create();await s.q.notify('a');assert.equal(s.q.sms.get('a',a).state,'uncertain');assert.equal(s.q.sms.get('a',b).state,'delivered');await s.q.notify('a');assert.equal(calls,2);}
 finally{s.close();}
});

test('legacy queued recipient migrates without losing SID or duplicating the delivery on restart',()=>{
 const s=setup();try{
 s.db.prepare('INSERT INTO human_sms_deliveries(request_id,destination,state,created_at,message_sid,provider_status) VALUES(?,?,?,?,?,?)').run('legacy',live.sms.to,'accepted',Date.now(),messageSid,'queued');
 const migrated=new HandoffQueue(s.db,{configPath:s.configPath,env});assert.equal(migrated.sms.get('legacy').message_sid,messageSid);assert.equal(migrated.sms.all('legacy').length,1);
 s.db.prepare("UPDATE human_sms_delivery_targets SET state='delivered' WHERE request_id='legacy'").run();
 const restarted=new HandoffQueue(s.db,{configPath:s.configPath,env});assert.equal(restarted.sms.get('legacy').state,'delivered');assert.equal(restarted.sms.all('legacy').length,1);
 }finally{s.close();}
});

test('live testing stays open only for the authorized account and never alerts from another account',async()=>{
 const config={...live,keepTesting:true,testingAccount:'tester.aipeople',notificationAccount:'tester.aipeople'};
 const s=setup(config,async()=>Response.json({sid:messageSid,status:'queued'}));
 try{s.create();assert.equal(s.q.shouldPause('a'),false);await s.q.notify('a');assert.equal(s.q.sms.get('a').state,'accepted');
 const other=new HandoffQueue(s.db,{configPath:s.configPath,env,accountUsername:'client.production',fetchImpl:()=>assert.fail('Wrong account')});other.create({id:'wrong',sender:'123'},'callback_requested',{name:'Guest',phone:'+12025550149'});assert.equal(other.get('wrong').state,'account_blocked');assert.equal(other.sms.all('wrong').length,0);assert.equal(other.shouldPause('wrong'),true);await other.notify('wrong');
 }finally{s.close();}
});

test('accepted callback uses formal personalized reassurance without an invented exact time',async()=>{
 const s=setup(live,async()=>Response.json({sid:messageSid,status:'queued'}));try{s.create();await s.q.notify('a');
 const text=s.q.reply('a','es');assert.match(text,/Gracias, Test/);assert.match(text,/Nuestro equipo se pondrá en contacto con usted lo antes posible/);assert.match(text,/Agradecemos su paciencia/);assert.doesNotMatch(text,/pendiente|No tengo una hora|reserva confirmada/);
 assert.match(s.q.reply('a','en'),/Our team will contact you as soon as possible/);
 }finally{s.close();}
});
