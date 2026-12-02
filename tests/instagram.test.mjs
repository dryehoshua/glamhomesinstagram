import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Inbox} from '../lib/inbox.mjs';
import {validSignature,incomingMessages,InstagramClient,splitText,rejectedRateLimit} from '../lib/instagram.mjs';
import {webhookServer} from '../lib/webhook.mjs';

const event=(id='m1',sender='22',at=Date.now())=>({id,sender,timestamp:at,text:'Hola',media:[]});
test('signed webhook rejects forgery, persists before ACK and deduplicates retries',async()=>{
 const inbox=new Inbox(':memory:');const secret='test-secret';
 const server=webhookServer({secret,verifyToken:'verify',accountId:'11',inbox});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}/webhooks/instagram`;
 try{
  let r=await fetch(base+'?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=7');assert.equal(r.status,403);
  r=await fetch(base+'?hub.mode=subscribe&hub.verify_token=verify&hub.challenge=7');assert.equal(await r.text(),'7');
  const body=JSON.stringify({object:'instagram',entry:[{id:'11',messaging:[{sender:{id:'22'},recipient:{id:'11'},timestamp:Date.now(),message:{mid:'m1',text:'Hola'}}]}]});
  r=await fetch(base,{method:'POST',body});assert.equal(r.status,403);assert.equal(inbox.stats().length,0);
  const signature='sha256='+createHmac('sha256',secret).update(body).digest('hex');
  assert.equal(validSignature(body+' ',signature,secret),false);
  for(let i=0;i<2;i++){r=await fetch(base,{method:'POST',body,headers:{'x-hub-signature-256':signature}});assert.equal(r.status,200);}
  assert.equal(inbox.stats()[0].count,1);
 }finally{await new Promise(r=>server.close(r));inbox.close();}
});
test('filters own messages, other accounts and unsupported receipts',()=>{
 const msg={sender:{id:'22'},recipient:{id:'11'},timestamp:Date.now(),message:{mid:'m',text:'Hi'}};
 const payload={object:'instagram',entry:[{id:'11',messaging:[msg,{...msg,message:{mid:'echo',is_echo:true,text:'Yo'}},{...msg,recipient:{id:'99'}},{...msg,message:undefined}]}]};
 assert.equal(incomingMessages(payload,'11').length,1);assert.equal(incomingMessages(payload,'99').length,0);
});
test('conversation ordering, independent customers, human pause and uncertainty block',()=>{
 const inbox=new Inbox(':memory:');inbox.add([event('a','22',100),event('b','22',101),event('c','33',102)]);
 assert.equal(inbox.next().id,'a');inbox.update('a',{state:'generating'});assert.equal(inbox.next().id,'c');
 inbox.update('a',{state:'uncertain'});assert.equal(inbox.next().id,'c');inbox.pause('33');assert.equal(inbox.next(),undefined);
 inbox.update('a',{state:'sent'});assert.equal(inbox.next().id,'b');inbox.close();
});
test('ambiguous network send must not automatically retry',async()=>{
 let calls=0;const client=new InstagramClient({accountId:'11',token:'secret',fetchImpl:async()=>{calls++;throw new Error('connection reset');}});
 await assert.rejects(client.send('22',{text:'Hola'}),e=>e.uncertain===true);assert.equal(calls,1);
});
test('only explicitly rejected rate limits can safely retry',()=>{
 assert.equal(rejectedRateLimit({status:403,code:4,uncertain:false}),true);
 assert.equal(rejectedRateLimit({status:503,code:4,uncertain:true}),false);
 assert.equal(rejectedRateLimit({status:400,code:100,uncertain:false}),false);
});
test('text chunks stay under Instagram limit',()=>{
 const chunks=splitText(('Hola México 🌴.\n').repeat(300));assert.ok(chunks.length>1);assert.ok(chunks.every(c=>Buffer.byteLength(c)<=900));
});
test('restart recovers generation but does not repeat an interrupted send',()=>{
 const dir=mkdtempSync(join(tmpdir(),'glam-inbox-'));const path=join(dir,'inbox.sqlite');
 try{
  let inbox=new Inbox(path);inbox.add([event('a','22'),event('b','33')]);
  inbox.update('a',{state:'generating'});inbox.update('b',{state:'sending'});inbox.close();
  inbox=new Inbox(path);assert.equal(inbox.next().id,'a');
  assert.equal(inbox.db.prepare('SELECT state FROM events WHERE id=?').get('b').state,'uncertain');inbox.close();
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('confirmed quota rejection retains reply and progress across restart, then releases the next message',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'glam-quota-')),path=join(dir,'inbox.sqlite');
 try{
  let inbox=new Inbox(path);inbox.add([event('a','22',100),event('b','22',101)]);
  const output=JSON.stringify([{text:'Already accepted'},{text:'Remaining reply'}]);
  inbox.update('a',{state:'ready',output,sent_count:1,send_attempts:2,next_at:5000,history:'[]'});inbox.close();
  inbox=new Inbox(path);assert.equal(inbox.next([],4999),undefined);
  const ready=inbox.next([],5000);assert.equal(ready.id,'a');assert.equal(ready.sent_count,1);assert.equal(ready.output,output);assert.equal(ready.send_attempts,2);
  inbox.complete(ready);assert.equal(inbox.next([],5000).id,'b');inbox.close();
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('quota diagnostics preserve numeric usage and retry delay without recording provider message',async()=>{
 const client=new InstagramClient({accountId:'11',token:'secret',fetchImpl:async()=>new Response(JSON.stringify({error:{code:4,message:'Application request limit reached'}}),{status:403,headers:{'retry-after':'90','x-app-usage':JSON.stringify({call_count:100,total_cputime:3,total_time:5,ignored:'private'})}})});
 await assert.rejects(client.send('22',{text:'Hello'}),e=>rejectedRateLimit(e)&&e.limitScope==='application'&&e.retryAfter===90&&e.rateUsage.call_count===100&&!('ignored'in e.rateUsage)&&!('providerMessage'in e));
});
test('villa postbacks are received and deduplicated; unknown, missing-ID and foreign-account events are ignored',()=>{
 const event={sender:{id:'22'},recipient:{id:'11'},timestamp:Date.now(),postback:{mid:'post1',title:'Choose villa',payload:'GH_SELECT_V1:aaaaaaaaaaaaaaaaaaaaaaa0'}};
 const payload={object:'instagram',entry:[{id:'11',messaging:[event,{...event,postback:{...event.postback,payload:'UNKNOWN'}},{...event,postback:{payload:event.postback.payload}},{...event,recipient:{id:'99'}}]}]};
 const rows=incomingMessages(payload,'11');assert.equal(rows.length,1);assert.equal(rows[0].quick_reply,event.postback.payload);
 const inbox=new Inbox(':memory:');try{inbox.add([...rows,...rows]);assert.equal(inbox.stats()[0].count,1);}finally{inbox.close();}
});
