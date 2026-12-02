import {readFile,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {join} from 'node:path';

export async function inspirationAsset(root){
 try{const m=JSON.parse(await readFile(join(root,'data/inspiration.json'),'utf8'));if(!/^[a-f0-9]{64}$/.test(m.sha256))return null;return {...m,file:join(root,'data/media',m.sha256+'.mp4'),path:'/media/inspiration/'+m.sha256+'.mp4'};}catch{return null;}
}
export async function inspirationMessage(root,accountId,photos){
 const asset=await inspirationAsset(root);if(!asset)throw Error('Inspiration video unavailable');
 const attachment=photos?.attachment(accountId,asset.sha256);
 if(attachment)return {attachment:{type:'video',payload:{attachment_id:attachment}}};
 const status=JSON.parse(await readFile(join(root,'data/service-status.json'),'utf8'));
 if(!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(status.origin||'')||status.phase!=='ready')throw Error('Public video unavailable');
 return {attachment:{type:'video',payload:{url:status.origin+asset.path}}};
}
export async function serveInspiration(req,res,root){
 const url=new URL(req.url,'http://localhost');if(!url.pathname.startsWith('/media/inspiration/'))return false;
 const asset=await inspirationAsset(root);
 if(!asset||url.pathname!==asset.path){res.writeHead(404).end();return true;}
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{Allow:'GET, HEAD'}).end();return true;}
 let size;try{size=(await stat(asset.file)).size;}catch{res.writeHead(404).end();return true;}
 let start=0,end=size-1,status=200;
 if(req.headers.range){const match=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);if(!match||!match[1]&&!match[2]){res.writeHead(416,{'Content-Range':`bytes */${size}`}).end();return true;}
  if(!match[1])start=Math.max(0,size-Number(match[2]));else {start=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]));}
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=size||end<start){res.writeHead(416,{'Content-Range':`bytes */${size}`}).end();return true;}status=206;
 }
 res.writeHead(status,{'Content-Type':'video/mp4','Content-Length':end-start+1,'Accept-Ranges':'bytes','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff',...(status===206?{'Content-Range':`bytes ${start}-${end}/${size}`}:{})});
 if(req.method==='HEAD')res.end();else{const stream=createReadStream(asset.file,{start,end});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);}return true;
}
