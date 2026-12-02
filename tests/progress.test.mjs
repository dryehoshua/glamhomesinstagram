import test from'node:test';import assert from'node:assert/strict';import{withProgress,deliverProgress}from'../lib/progress.mjs';import{Inbox}from'../lib/inbox.mjs';import{mkdtempSync,rmSync}from'node:fs';import{tmpdir}from'node:os';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
test('progress occurs only for slow pending work and preserves eventual failures',async()=>{
 let n=0;assert.equal(await withProgress(async()=>42,async()=>n++,20),42);assert.equal(n,0);
 assert.equal(await withProgress(async()=>{await sleep(30);return 7;},async()=>n++,5),7);assert.equal(n,1);
 await assert.rejects(withProgress(async()=>{await sleep(20);throw Error('availability failed');},async()=>n++,5),/availability failed/);assert.equal(n,2);
});
function make(){const inbox=new Inbox(':memory:');inbox.add([{id:'e',sender:'22',timestamp:Date.now(),text:'dates',media:[]}]);inbox.update('e',{state:'generating'});return {inbox,event:inbox.db.prepare('SELECT * FROM events').get()};}
test('simultaneous progress timers send once without advancing the final-response queue',async()=>{
 const {inbox,event}=make();let sends=0;try{const args={event,inbox,language:'es',kind:'availability',client:{send:async(_,m)=>{assert.match(m.text,/disponibilidad/);sends++;await sleep(10);return{message_id:'p'};}}};await Promise.all([deliverProgress(args),deliverProgress(args)]);assert.equal(sends,1);const e=inbox.db.prepare('SELECT * FROM events').get();assert.equal(e.progress_state,'sent');assert.equal(e.sent_count,0);assert.equal(e.state,'generating');}finally{inbox.close();}
});
test('human pause suppresses progress and ambiguous delivery blocks automatic continuation',async()=>{
 const {inbox,event}=make();try{await deliverProgress({event,inbox,allowed:async()=>false,client:{send:()=>assert.fail('paused')}});assert.equal(inbox.db.prepare('SELECT progress_state FROM events').get().progress_state,'none');await deliverProgress({event,inbox,client:{send:async()=>{const e=Error('network');e.uncertain=true;throw e;}}});assert.equal(inbox.db.prepare('SELECT state FROM events').get().state,'uncertain');}finally{inbox.close();}
});
test('restart never repeats a progress message whose send was interrupted',()=>{
 const dir=mkdtempSync(tmpdir()+'/glam-progress-');try{let inbox=new Inbox(dir+'/inbox.sqlite');inbox.add([{id:'e',sender:'22',timestamp:100,text:'Hi',media:[]}]);inbox.update('e',{state:'generating',progress_state:'sending'});inbox.close();inbox=new Inbox(dir+'/inbox.sqlite');assert.equal(inbox.db.prepare('SELECT state FROM events').get().state,'uncertain');assert.equal(inbox.next(),undefined);inbox.close();}finally{rmSync(dir,{recursive:true,force:true});}
});
