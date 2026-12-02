import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';
import {InstagramSmsTest} from '../lib/instagram-sms-test.mjs';import {callbackFlow} from '../lib/callback-flow.mjs';
const env={TWILIO_ACCOUNT_SID:'AC'+'1'.repeat(32),TWILIO_API_KEY_SID:'SK'+'2'.repeat(32),TWILIO_API_KEY_SECRET:'test',TWILIO_FROM:'+12025550148'};
const sid='SM'+'3'.repeat(32),now=Date.now();
function setup(fetchImpl){const db=new DatabaseSync(':memory:');const options={accountUsername:'tester.aipeople',env,fetchImpl,now:()=>now};const queue=new InstagramSmsTest(db,options);
db.prepare('INSERT INTO instagram_sms_tests(id,account_username,sender,destination,contact_name,contact_phone,armed_at,expires_at) VALUES(?,?,?,?,?,?,?,?)').run('test1','tester.aipeople','123','+525555550147','@testuser','+12025550149',now-1000,now+86400000);
return {db,queue,options,generated:{context:{language:'es',serviceRecovery:{attempts:2,stage:'collecting'},bookingDraft:{checkIn:'2027-01-03',checkOut:'2027-01-07',guests:10,listingId:'v'},selected:{listingId:'v',title:'Lake Villa'}}},event:{id:'e',sender:'123',at:now,text:'Quiero hablar con una persona'},state:()=>db.prepare('SELECT state FROM instagram_sms_tests').get().state};}

test('armed Instagram test sends on the second explicit human request before collecting more details',async()=>{
let posts=0;const s=setup(async(_,o)=>{posts++;const body=new URLSearchParams(o.body);assert.equal(body.get('To'),'+525555550147');assert.match(body.get('Body'),/^PRUEBA/);assert.match(body.get('Body'),/@testuser/);assert.match(body.get('Body'),/10/);assert.match(body.get('Body'),/Lake Villa/);return Response.json({sid,status:'queued'});});
try{let context={language:'es'};for(let i=0;i<2;i++){const r=callbackFlow(s.event.text,context,'es');context.serviceRecovery=r.state;const response=await s.queue.handle({...s.event,id:'e'+i},{context:{...s.generated.context,...context}});assert.equal(!!response,i===1);assert.equal(posts,i===1?1:0);}
assert.equal(s.state(),'accepted');await s.queue.handle({...s.event,id:'e4'},s.generated);assert.equal(posts,1);
}finally{s.db.close();}
});

test('test cannot send for another user, account, old event, or an unrelated message',async()=>{
const s=setup(()=>assert.fail('Unauthorized test'));try{
assert.equal(await s.queue.handle({...s.event,sender:'999'},s.generated),null);
assert.equal(await s.queue.handle({...s.event,at:now-2000},s.generated),null);
assert.equal(await s.queue.handle({...s.event,text:'Fotos de la piscina'},s.generated),null);
const other=new InstagramSmsTest(s.db,{...s.options,accountUsername:'another.account'});assert.equal(await other.handle(s.event,s.generated),null);
s.db.prepare('UPDATE instagram_sms_tests SET expires_at=?').run(now-1);assert.equal(await s.queue.handle(s.event,s.generated),null);await s.queue.flush();assert.equal(s.state(),'expired');
}finally{s.db.close();}});

test('concurrent claims and a restart cannot duplicate a test SMS',async()=>{
let calls=0;const s=setup(async()=>{calls++;return Response.json({sid,status:'queued'});});try{await Promise.all([s.queue.handle(s.event,s.generated),s.queue.handle({...s.event,id:'e2'},s.generated)]);assert.equal(calls,1);
const restarted=new InstagramSmsTest(s.db,s.options);await restarted.handle({...s.event,id:'e3'},s.generated);assert.equal(calls,1);
s.db.prepare("UPDATE instagram_sms_tests SET state='sending'").run();new InstagramSmsTest(s.db,s.options);assert.equal(s.state(),'uncertain');await s.queue.handle(s.event,s.generated);assert.equal(calls,1);
}finally{s.db.close();}});

test('uncertain send stays uncertain and delivery polling never resends',async()=>{
const s=setup(async()=>{throw Error('network');});try{const r=await s.queue.handle(s.event,s.generated);assert.equal(s.state(),'uncertain');assert.match(r.reply,/aviso al equipo está pendiente/);assert.doesNotMatch(r.reply,/SMS|duplicados|automáticamente/);await s.queue.flush();}finally{s.db.close();}
let posts=0,gets=0;const p=setup(async(_,o)=>{if(o.method==='POST')posts++;else gets++;return Response.json({sid,status:o.method==='POST'?'queued':'delivered'});});try{await p.queue.handle(p.event,p.generated);p.db.prepare('UPDATE instagram_sms_tests SET next_at=0').run();await p.queue.flush();assert.equal(p.state(),'delivered');await p.queue.flush();assert.equal(posts,1);assert.equal(gets,1);}finally{p.db.close();}
});

test('geo-blocked alert still asks for contact and records the reason for the operator',async()=>{
 const s=setup(async()=>Response.json({code:21408},{status:400}));try{
 s.generated.output=[{text:'¿Me indica su nombre y teléfono con clave de país?'}];
 s.generated.history=[{role:'user',content:'Propongo una colaboración de Instagram'}];
 const r=await s.queue.handle(s.event,s.generated);assert.match(r.reply,/nombre y teléfono/);assert.match(r.reply,/aviso al equipo está pendiente/);assert.doesNotMatch(r.reply,/SMS|duplicados|Twilio|21408/);
 assert.equal(s.db.prepare('SELECT error_code FROM instagram_sms_tests').get().error_code,21408);
 }finally{s.db.close();}
});
