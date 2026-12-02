import {mkdir,cp,copyFile,lstat,rename,symlink,readFile,writeFile,chmod,access} from 'node:fs/promises';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
const source=fileURLToPath(new URL('../',import.meta.url));
const runtime=homedir()+'/Library/Application Support/GlamHomesInstagram';
const label='com.glamhomes.instagram',target=`gui/${process.getuid()}`;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
process.umask(0o077);
try{execFileSync('/bin/launchctl',['bootout',target+'/'+label],{stdio:'pipe'});}catch{}
async function stopLegacy(file,signature){
 let pid;try{pid=Number(await readFile(source+file,'utf8'));}catch(e){if(e.code==='ENOENT')return;throw e;}
 if(!Number.isSafeInteger(pid)||pid<=1)throw new Error('Invalid PID file');
 let cmd;try{cmd=execFileSync('/bin/ps',['-p',String(pid),'-o','command='],{encoding:'utf8'});}catch{return;}
 if(!cmd.includes(signature))throw new Error('PID belongs to another process; review manually');
 process.kill(pid,'SIGTERM');
 for(let i=0;i<450;i++){try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')return;throw e;}await sleep(100);}
 throw new Error('Process has not stopped gracefully');
}
await stopLegacy('data/instagram-server.lock','instagram-server.mjs');
await stopLegacy('data/instagram-tunnel.pid','cloudflared');
for(const p of [runtime,runtime+'/bin',runtime+'/.cache',runtime+'/scripts'])await mkdir(p,{recursive:true,mode:0o700});
async function migrate(relative){
 const from=source+relative,to=runtime+'/'+relative;
 const stat=await lstat(from);if(stat.isSymbolicLink())return;
 try{await access(to);throw new Error('Runtime data already exists; refuse overwrite: '+relative);}catch(e){if(e.code!=='ENOENT')throw e;}
 await rename(from,to);await symlink(to,from,stat.isDirectory()?'dir':'file');
}
await migrate('data');await migrate('logs');await migrate('.env');
try{await migrate('.cache/guesty-token.json');}catch(e){if(e.code!=='ENOENT')throw e;}
for(const p of ['instagram-server.mjs','instagram-admin.mjs','guesty.mjs','package.json','lib','Main knowledge'])await cp(source+p,runtime+'/'+p,{recursive:true});
await cp(source+'scripts',runtime+'/scripts',{recursive:true});
await copyFile(process.execPath,runtime+'/bin/node');await chmod(runtime+'/bin/node',0o700);
await copyFile(source+'.cache/bin/cloudflared',runtime+'/bin/cloudflared');await chmod(runtime+'/bin/cloudflared',0o700);
await chmod(runtime+'/.env',0o600);
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const plist=`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${escape(runtime)}/bin/node</string><string>--env-file=${escape(runtime)}/.env</string><string>${escape(runtime)}/scripts/service-supervisor.mjs</string></array>
<key>WorkingDirectory</key><string>${escape(runtime)}</string>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>30</integer>
<key>ExitTimeOut</key><integer>60</integer>
<key>StandardOutPath</key><string>${escape(runtime)}/logs/service-supervisor.log</string>
<key>StandardErrorPath</key><string>${escape(runtime)}/logs/service-supervisor.log</string>
</dict></plist>`;
const dir=homedir()+'/Library/LaunchAgents';await mkdir(dir,{recursive:true});
const file=dir+'/'+label+'.plist';await writeFile(file,plist,{mode:0o600});
execFileSync('/usr/bin/plutil',['-lint',file],{stdio:'pipe'});
execFileSync('/bin/launchctl',['enable',target+'/'+label],{stdio:'pipe'});
execFileSync('/bin/launchctl',['bootstrap',target,file],{stdio:'pipe'});
console.log(JSON.stringify({installed:true,label,runtime,startup:'User login',status:runtime+'/data/service-status.json'}));
