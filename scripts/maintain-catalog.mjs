import {spawn}from'node:child_process';import{fileURLToPath}from'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
let current;let closing=false;
for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>{closing=true;current?.kill(sig);});
for(const [file,args]of [['refresh-public-catalog.mjs',[]],['sync-photo-library.mjs',[]],['prepare-instagram-media.mjs',[]]]){
 if(closing)break;
 const code=await new Promise((resolve,reject)=>{current=spawn(process.execPath,['--env-file='+root+'.env',root+'scripts/'+file,...args],{cwd:root,stdio:'inherit'});current.on('error',reject);current.on('exit',code=>resolve(code));});
 if(code!==0){process.exitCode=1;break;}
}
