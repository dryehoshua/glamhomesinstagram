import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,mkdir,writeFile,rm}from'node:fs/promises';import{tmpdir}from'node:os';import{join}from'node:path';import{createServer}from'node:http';import{serveInspiration,inspirationMessage}from'../lib/inspiration.mjs';
test('only the fixed inspiration file is exposed and range/HEAD requests are bounded',async()=>{
 const root=await mkdtemp(join(tmpdir(),'glam-video-'));const sha='a'.repeat(64);await mkdir(join(root,'data/media'),{recursive:true});await writeFile(join(root,'data/inspiration.json'),JSON.stringify({sha256:sha}));await writeFile(join(root,'data/media',sha+'.mp4'),'0123456789');const path='/media/inspiration/'+sha+'.mp4';
 const server=createServer(async(req,res)=>{if(!await serveInspiration(req,res,root))res.writeHead(404).end();});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  let r=await fetch(base+path,{headers:{Range:'bytes=2-5'}});assert.equal(r.status,206);assert.equal(await r.text(),'2345');assert.equal(r.headers.get('content-range'),'bytes 2-5/10');
  r=await fetch(base+path,{method:'HEAD'});assert.equal(r.headers.get('content-length'),'10');assert.equal(await r.text(),'');
  assert.equal((await fetch(base+path,{headers:{Range:'bytes=20-30'}})).status,416);assert.equal((await fetch(base+'/media/inspiration/secret.env')).status,404);
  const message=await inspirationMessage(root,'123',{attachment:()=> '987'});assert.deepEqual(message,{attachment:{type:'video',payload:{attachment_id:'987'}}});
 }finally{await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});}
});
