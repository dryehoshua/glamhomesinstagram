import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {PhotoLibrary} from '../lib/photo-library.mjs';
import {InstagramClient} from '../lib/instagram.mjs';
// Photo synchronization is local only. Never pre-upload the photo catalog to Meta.
if(process.argv.slice(2).length){console.error('Photo preloading is disabled. This script prepares only the approved inspiration video.');process.exit(2);}
const root=fileURLToPath(new URL('../',import.meta.url));process.chdir(root);process.umask(0o077);
const library=new PhotoLibrary('data/property-media.sqlite'),account=process.env.INSTAGRAM_ACCOUNT_ID;
const client=new InstagramClient({token:process.env.INSTAGRAM_ACCESS_TOKEN,accountId:account,version:process.env.META_GRAPH_VERSION});
const status={at:new Date().toISOString(),mode:'inspiration_video_only',videoReady:false,uploadSupported:false};
try{
 const video=JSON.parse(await readFile('data/inspiration.json','utf8'));
 if(!library.attachment(account,video.sha256))library.rememberAttachment(account,video.sha256,await client.uploadAttachment('video',{file:await readFile('data/media/'+video.sha256+'.mp4'),name:'glam-homes-inspiration.mp4'}));
 status.videoReady=true;status.uploadSupported=true;
}catch(e){status.fallback='Exact video public URL';status.reason=/Meta attachment HTTP \d+ code \d+/.exec(e.message)?.[0]||'Upload unavailable';}
await writeFile('data/media-upload-status.json',JSON.stringify(status,null,2));console.log(JSON.stringify(status));library.close();
