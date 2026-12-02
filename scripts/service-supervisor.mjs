import {spawn} from 'node:child_process';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {openSync,closeSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {quickTunnelOrigin,clearDeadLock,reconcileSubscription,probeTunnel} from '../lib/service-recovery.mjs';
process.umask(0o077);
const root=fileURLToPath(new URL('../',import.meta.url));process.chdir(root);
await mkdir('logs',{recursive:true});await mkdir('data',{recursive:true});
let worker,tunnel,awake,origin=null,configured=null,closing=false,tunnelBroken=false,publicFailures=0,workerFailures=0,lastSubscriptionCheck=0,lastCatalogCheck=0,catalogJob=null,tunnelStartedAt=0;
try{const publicAt=Date.parse(JSON.parse(await readFile('data/public-revalidation.json','utf8')).verifiedAt),photoAt=Date.parse(JSON.parse(await readFile('data/photo-sync-status.json','utf8')).at);if(Number.isFinite(publicAt)&&Number.isFinite(photoAt))lastCatalogCheck=Math.min(publicAt,photoAt);}catch{}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const log=(event,detail={})=>console.log(JSON.stringify({at:new Date().toISOString(),event,...detail}));
async function status(phase,extra={}){await writeFile('data/service-status.json',JSON.stringify({at:new Date().toISOString(),phase,supervisor:process.pid,worker:worker?.pid,tunnel:tunnel?.pid,idleSleepGuard:awake?.pid,origin,callback:configured,...extra},null,2));}
function keepAwake(){
 // Prevent idle system sleep, but allow the display to sleep. Assertion ends with this supervisor.
 const child=spawn('/usr/bin/caffeinate',['-i','-w',String(process.pid)],{stdio:'ignore'});awake=child;
 child.on('error',()=>{if(awake===child)awake=null;log('idle_sleep_guard_failed');});
 child.on('exit',()=>{if(awake===child)awake=null;log('idle_sleep_guard_exited');});
 log('idle_sleep_guard_started',{pid:child.pid});
}
function startWorker(){
 const fd=openSync('logs/instagram-server.log','a',0o600);
 worker=spawn(process.execPath,['--env-file='+root+'.env',root+'instagram-server.mjs'],{cwd:root,stdio:['ignore',fd,fd]});closeSync(fd);
 const child=worker;child.on('error',()=>log('worker_spawn_failed'));child.on('exit',()=>{if(worker===child)worker=null;log('worker_exited');});log('worker_started',{pid:child.pid});
}
function startTunnel(){
 origin=null;configured=null;publicFailures=0;tunnelBroken=false;tunnelStartedAt=Date.now();
 tunnel=spawn(root+'bin/cloudflared',['tunnel','--url','http://127.0.0.1:8787','--no-autoupdate'],{cwd:root,stdio:['ignore','pipe','pipe']});
 const child=tunnel;let tail='';
 const consume=chunk=>{tail=(tail+chunk.toString()).slice(-16000);const found=quickTunnelOrigin(tail);if(found&&origin!==found){origin=found;log('tunnel_url',{origin});}if(/Unauthorized: Tunnel not found/i.test(tail))tunnelBroken=true;};
 child.stdout.on('data',consume);child.stderr.on('data',consume);child.on('error',()=>log('tunnel_spawn_failed'));child.on('exit',()=>{if(tunnel===child){tunnel=null;origin=null;configured=null;}log('tunnel_exited');});log('tunnel_started',{pid:child.pid});
}
async function stopChild(child){
 if(!child||child.exitCode!==null||child.signalCode)return;
 child.kill('SIGTERM');for(let i=0;i<400&&child.exitCode===null&&!child.signalCode;i++)await sleep(100);
 if(child.exitCode===null&&!child.signalCode)child.kill('SIGKILL');
}
async function probe(base){
 if(base.startsWith('https://'))return probeTunnel(base,process.env.INSTAGRAM_VERIFY_TOKEN);
 const challenge=randomUUID();const query=new URLSearchParams({'hub.mode':'subscribe','hub.verify_token':process.env.INSTAGRAM_VERIFY_TOKEN,'hub.challenge':challenge});
 const response=await fetch(base+'/webhooks/instagram?'+query,{signal:AbortSignal.timeout(10000),redirect:'error'});
 return response.ok&&(await response.text())===challenge;
}
async function online(){try{const r=await fetch('https://graph.facebook.com/',{signal:AbortSignal.timeout(5000)});await r.body?.cancel();return true;}catch{return false;}}
async function cycle(){
 if(closing)return;
 if(!awake)keepAwake();
 if(!worker){await clearDeadLock('data/instagram-server.lock');startWorker();}
 if(!await probe('http://127.0.0.1:8787').catch(()=>false)){workerFailures++;await status('starting_worker');if(workerFailures>=6){log('restarting_unresponsive_worker');await stopChild(worker);workerFailures=0;}return;}
 workerFailures=0;
 if(closing)return;
 if(!tunnel)startTunnel();
 if(tunnelBroken){log('replacing_expired_tunnel');await stopChild(tunnel);await status('reconnecting');return;}
 if(!origin){await status('connecting_tunnel');if(Date.now()-tunnelStartedAt>120000){log('replacing_stalled_tunnel');await stopChild(tunnel);}return;}
 const reachable=await probe(origin).catch(()=>false);
 if(!reachable){
   if(await online())publicFailures++;else publicFailures=0;
   await status('reconnecting',{publicFailures});
   if(publicFailures>=3&&Date.now()-tunnelStartedAt>120000){log('replacing_unreachable_tunnel');await stopChild(tunnel);}return;
 }
 publicFailures=0;
 if(closing)return;
 if(configured!==origin+'/webhooks/instagram'||Date.now()-lastSubscriptionCheck>600000){
   const result=await reconcileSubscription({origin,appId:process.env.META_APP_ID,secret:process.env.META_APP_SECRET,verifyToken:process.env.INSTAGRAM_VERIFY_TOKEN,version:process.env.META_GRAPH_VERSION});
   configured=result.callback;lastSubscriptionCheck=Date.now();if(result.changed)log('webhook_restored',{callback:configured});
 }
 await status('ready');
 // Audit all sitemap entries and refresh only independently verified public properties.
 if(!closing&&!catalogJob&&Date.now()-lastCatalogCheck>12*3600000){
   lastCatalogCheck=Date.now();const fd=openSync('logs/catalog-maintenance.log','a',0o600);
   catalogJob=spawn(process.execPath,['--env-file='+root+'.env',root+'scripts/maintain-catalog.mjs'],{cwd:root,stdio:['ignore',fd,fd]});closeSync(fd);
   catalogJob.on('error',()=>log('catalog_refresh_failed'));catalogJob.on('exit',code=>{catalogJob=null;if(code!==0)lastCatalogCheck=Date.now()-12*3600000+15*60000;log('catalog_refresh_finished',{code});});
 }
}
async function stop(){if(closing)return;closing=true;await Promise.all([stopChild(worker),stopChild(tunnel),stopChild(catalogJob),stopChild(awake)]);await status('stopped');process.exit(0);}
process.on('SIGTERM',()=>void stop());process.on('SIGINT',()=>void stop());
log('supervisor_started');
while(!closing){try{await cycle();}catch(e){log('recovery_pending',{reason:e.message.startsWith('Meta subscription')?e.message:'Connection or service unavailable'});await status('recovery_pending');}await sleep(configured?30000:5000);}
