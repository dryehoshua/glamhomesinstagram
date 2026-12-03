import {HandoffQueue} from './lib/handoff.mjs';
import {InstagramSmsTest} from './lib/instagram-sms-test.mjs';
import {handoffSummary} from './lib/handoff-context.mjs';
import {restoreContact} from './lib/contact-memory.mjs';
import {fileURLToPath} from 'node:url';
import {mkdir,open,unlink,appendFile,access} from 'node:fs/promises';
import {unlinkSync} from 'node:fs';
import {Inbox} from './lib/inbox.mjs';
import {InstagramClient,rejectedRateLimit} from './lib/instagram.mjs';
import {webhookServer} from './lib/webhook.mjs';
import {Catalog} from './lib/catalog.mjs';
import {GuestyClient} from './lib/guesty.mjs';
import {protectGuestContact} from './lib/guest-contact-policy.mjs';
import {applyBrandVoice} from './lib/brand-voice.mjs';
import {ConciergeTools} from './lib/concierge-tools.mjs';
import {generateReply} from './lib/respond.mjs';
import {PhotoLibrary} from './lib/photo-library.mjs';
import {messageLanguage} from './lib/experience.mjs';
import {withProgress,deliverProgress} from './lib/progress.mjs';

process.umask(0o077);
const root=fileURLToPath(new URL('./',import.meta.url));
await mkdir(root+'data',{recursive:true,mode:0o700});await mkdir(root+'logs',{recursive:true,mode:0o700});
// One worker process owns this SQLite queue; refuse concurrent launches.
const lockPath=root+'data/instagram-server.lock';
let lock;try{lock=await open(lockPath,'wx',0o600);await lock.writeFile(String(process.pid));}
catch{throw new Error('Servidor ya iniciado o lock pendiente. Revisa el PID antes de retirar data/instagram-server.lock.');}
process.on('exit',()=>{try{unlinkSync(lockPath);}catch{}});
const accountId=process.env.INSTAGRAM_ACCOUNT_ID;
const client=new InstagramClient({accountId,token:process.env.INSTAGRAM_ACCESS_TOKEN,version:process.env.META_GRAPH_VERSION||'v27.0'});
const identity=await client.identity();if(String(identity.id)!==accountId)throw new Error('La cuenta autorizada no coincide');
const inbox=new Inbox(root+'data/instagram-inbox.sqlite');
const handoffs=new HandoffQueue(inbox.db,{accountUsername:identity.username});
const smsTests=new InstagramSmsTest(inbox.db,{accountUsername:identity.username});
const catalog=new Catalog(root+'data/glam-homes-catalog.sqlite');
const tools=new ConciergeTools({catalog,guesty:new GuestyClient()});
const photos=new PhotoLibrary(root+'data/property-media.sqlite');
const active=new Set();let closing=false;
const enabled=process.env.INSTAGRAM_SEND_ENABLED==='true';
const log=async(type,data={})=>{try{await appendFile(root+'logs/instagram-events.jsonl',JSON.stringify({at:new Date().toISOString(),type,...data})+'\n',{mode:0o600});}catch{console.error('Log write failed');}};
const paused=async()=>{try{await access(root+'data/PAUSE_INSTAGRAM');return true;}catch{return false;}};
async function processEvent(event) {

  try {
    if(event.at<Date.now()-23*3600000){inbox.update(event.id,{state:'expired',error:'Outside conservative reply window'});return;}
    if(event.state==='pending') {
      inbox.update(event.id,{state:'generating',attempts:event.attempts+1});
      const started=Date.now(),conversation=inbox.conversation(event.sender);
      const history=JSON.parse(conversation.history),context=restoreContact(JSON.parse(conversation.context||'{}'),inbox.db,event.sender);
      const profileTtl=context.identity?.username?7*86400000:300000;
      if(Date.now()-(context.identityCheckedAt||0)>profileTtl){
        const identity=await client.userProfile(event.sender);if(identity)context.identity=identity;
        context.identityCheckedAt=Date.now();
      }

      // Old conversations already have events; recover their last activity without erasing memory.
      if(!context.lastInboundAt)context.lastInboundAt=inbox.previousInboundAt(event);
      let progress;
      const sendProgress=kind=>progress??=deliverProgress({event,inbox,client,kind,language:messageLanguage(event.text,context.language),log,
        allowed:async()=>enabled&&!await paused()&&!inbox.conversation(event.sender).paused&&event.at>=Date.now()-23*3600000});
      const scopedTools={catalog:tools.catalog,guesty:tools.guesty,definitions:tools.definitions,execute:(name,args)=>
        ['search_properties','search_by_price'].includes(name)&&args?.checkIn?withProgress(()=>tools.execute(name,args),()=>sendProgress(name==='search_by_price'?'pricing':'availability'),5000):tools.execute(name,args)};
      const generated=await withProgress(()=>generateReply({event,history,context,core:scopedTools,photos,root,accountId,apiKey:process.env.OPENAI_API_KEY,model:process.env.OPENAI_MODEL}),()=>sendProgress('working'),7500);
      const smsTest=enabled&&!await paused()?await smsTests.handle(event,generated):null;
      if(smsTest){
        generated.output=[{text:smsTest.reply}];generated.history.at(-1).content=smsTest.reply;
        generated.context.serviceRecovery.smsTestId=smsTest.id;
        delete generated.callback;
      }
      if(generated.escalation&&!smsTest&&!generated.callback){
        handoffs.create(event,'human_requested',null,{summary:handoffSummary(generated.context,generated.history)});
        if(enabled&&!await paused())await handoffs.notify(event.id);
        generated.context.serviceRecovery.requestId=event.id;
        const question=generated.output.filter(m=>m.text).map(m=>m.text).join(' ');
        const reply=handoffs.notice(event.id,generated.context.language)+' '+question;
        generated.output=[{text:reply}];generated.history.at(-1).content=reply;
      }
      if(generated.callback){
        handoffs.create(event,'callback_requested',generated.callback,{parentId:generated.context.serviceRecovery.requestId,summary:handoffSummary(generated.context,generated.history)});if(enabled&&!await paused())await handoffs.notify(event.id);
        const reply=(generated.supportIntro||'')+handoffs.reply(event.id,generated.context.language);generated.output=[{text:reply}];generated.history.at(-1).content=reply;
        generated.context.serviceRecovery=!handoffs.shouldPause(event.id)?{attempts:0,stage:'idle',lastHandoffRequestId:event.id}:{attempts:2,stage:'requested',requestId:event.id};
      }
      if(progress)await progress;
      const protectedOutput=applyBrandVoice(protectGuestContact(structuredClone(generated.output),generated.context.language),generated.context.language);
      if(JSON.stringify(protectedOutput)!==JSON.stringify(generated.output)){
        generated.output=protectedOutput;generated.history.at(-1).content=protectedOutput.filter(m=>m.text).map(m=>m.text).join('\n');
      }
      if(inbox.db.prepare('SELECT state FROM events WHERE id=?').get(event.id).state!=='generating')return;
      event.output=JSON.stringify(generated.output);event.history=JSON.stringify(generated.history);event.context=JSON.stringify(generated.context);
      inbox.update(event.id,{state:'ready',output:event.output,history:event.history,context:event.context,usage:JSON.stringify(generated.usage),error:null});
      await log('generated',{...generated.usage,duration_ms:Date.now()-started,messages:generated.output.length,card_count:generated.output.reduce((n,m)=>n+((m.message||m).attachment?.payload?.elements?.length||0),0),quick_reply_count:generated.output.reduce((n,m)=>n+((m.message||m).quick_replies?.length||0),0)});
    }
    if(!enabled || await paused() || inbox.conversation(event.sender).paused)return;
    const output=JSON.parse(event.output);
    for(let i=event.sent_count;i<output.length;i++){
      if(await paused()||inbox.conversation(event.sender).paused)return;
      if(event.at<Date.now()-23*3600000){inbox.update(event.id,{state:'expired'});return;}
      inbox.update(event.id,{state:'sending'});
      const sendStarted=Date.now();
      let sent;
      try{sent=await client.send(event.sender,output[i].message||output[i]);}
      catch(e){
        if(rejectedRateLimit(e)){
          const attempt=(event.send_attempts||0)+1,delay=Math.max((e.retryAfter||0)*1000,Math.min(900000,60000*2**Math.min(attempt-1,4)));
          inbox.update(event.id,{state:'ready',send_attempts:attempt,next_at:Date.now()+delay,error:'Meta rejected rate-limited send; queued for retry'});
          await log('send_rate_limited',{retry_in_ms:delay,code:e.code,subcode:e.subcode,provider_retry_seconds:e.retryAfter,scope:e.limitScope,app_usage:e.rateUsage});return;
        }
        // Only an explicit rejected template permits text fallback. Never retry ambiguous delivery.
        if(!e.uncertain&&e.status===400&&e.code===100&&output[i].fallback){
          output.splice(i,1,...output[i].fallback);event.output=JSON.stringify(output);
          inbox.update(event.id,{state:'ready',output:event.output});await log('carousel_text_fallback');i--;continue;
        }
        inbox.update(event.id,{state:e.uncertain?'uncertain':'failed',error:e.message});await log('send_failed',{uncertain:!!e.uncertain,status:e.status});return;
      }
      if(!sent.message_id){inbox.update(event.id,{state:'uncertain',error:'Missing message_id'});return;}
      inbox.db.prepare('INSERT OR IGNORE INTO sent_messages(id,sender) VALUES(?,?)').run(sent.message_id,event.sender);
      inbox.update(event.id,{state:'ready',sent_count:i+1,send_attempts:0,error:null});
      await log('message_accepted',{duration_ms:Date.now()-sendStarted,kind:(output[i].message||output[i]).attachments?'gallery':(output[i].message||output[i]).attachment?.type||'text'});
    }
    inbox.complete(event);if(handoffs.shouldPause(event.id))inbox.pause(event.sender);
    await log('sent',{elapsed_since_inbound_ms:Date.now()-event.at,messages:output.length});
  }catch{
    const current=inbox.db.prepare('SELECT state,sent_count FROM events WHERE id=?').get(event.id);
    if(current.state==='sent')return;
    if(current.state!=='generating' || current.sent_count>0){inbox.update(event.id,{state:'uncertain',error:'Processing interrupted; review before resending'});return;}
    const attempts=event.attempts+1;
    inbox.update(event.id,{state:attempts>=3?'failed':'pending',attempts,next_at:Date.now()+attempts*10000,error:'Generation failed; inspect provider health'});
    await log('generation_failed',{attempts});
  }
}
async function tick(){
  if(closing||await paused())return;
  while(active.size<3){const e=inbox.next([...active]);if(!e)break;
    if(e.state==='ready'&&!enabled)break;
    active.add(e.sender);processEvent(e).finally(()=>active.delete(e.sender));
  }
}
const server=webhookServer({secret:process.env.META_APP_SECRET,verifyToken:process.env.INSTAGRAM_VERIFY_TOKEN,accountId,inbox,mediaRoot:root,
  onAccepted:messages=>{void log('webhook',{accepted:messages.length});void tick();}});
server.requestTimeout=15000;server.headersTimeout=10000;
server.listen(Number(process.env.PORT||8787),'127.0.0.1',()=>console.log(JSON.stringify({ready:true,account:identity.username,sendEnabled:enabled,port:Number(process.env.PORT||8787)})));
const timer=setInterval(()=>void tick(),1000);let notifying=false;const notificationTimer=setInterval(()=>{if(!closing&&enabled&&!notifying){notifying=true;Promise.allSettled([handoffs.flush(),smsTests.flush()]).then(results=>{if(results.some(r=>r.status==='rejected'))return log('human_notification_failed');}).finally(()=>{notifying=false;});}},30000);
async function stop(){if(closing)return;closing=true;clearInterval(timer);clearInterval(notificationTimer);server.close();
  while(active.size||notifying)await new Promise(r=>setTimeout(r,100));inbox.close();catalog.close();photos.close();await lock.close();await unlink(lockPath);process.exit(0);}
process.on('SIGTERM',stop);process.on('SIGINT',stop);
