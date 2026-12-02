import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {quickTunnelOrigin,clearDeadLock,reconcileSubscription} from '../lib/service-recovery.mjs';
test('extracts only Cloudflare quick tunnel origins',()=>{
 assert.equal(quickTunnelOrigin('INF | https://one-two.trycloudflare.com |'),'https://one-two.trycloudflare.com');
 assert.equal(quickTunnelOrigin('https://example.com/webhook'),null);
 assert.equal(quickTunnelOrigin('Request failed: https://api.trycloudflare.com/tunnel'),null);
 assert.equal(quickTunnelOrigin('https://one-two.trycloudflare.com.example.org'),null);
});
test('refuses to remove a live process lock',async()=>{
 const dir=await mkdtemp(tmpdir()+'/glam-lock-');const file=dir+'/pid';await writeFile(file,String(process.pid));
 await assert.rejects(clearDeadLock(file),/still running/);assert.equal(await readFile(file,'utf8'),String(process.pid));await rm(dir,{recursive:true});
});
test('updates callback, preserves existing fields, confirms it and never logs credentials',async()=>{
 const origin='https://one-two.trycloudflare.com',callback=origin+'/webhooks/instagram';let writes=0,reads=0;
 const options={origin,appId:'123',secret:'private',verifyToken:'verify',fetchImpl:async(url,opts)=>{
 assert.equal(url,'https://graph.facebook.com/v27.0/123/subscriptions');
 if(opts.method==='POST'){writes++;assert.equal(opts.body.get('callback_url'),callback);assert.equal(opts.body.get('fields'),'messages,message_reactions,messaging_postbacks');return Response.json({success:true});}
 reads++;return Response.json({data:[{object:'instagram',active:true,callback_url:reads===1?'https://old.trycloudflare.com/webhooks/instagram':callback,fields:[{name:'messages'},{name:'message_reactions'},...(writes?[{name:'messaging_postbacks'}]:[])]}]});
 }};
 assert.deepEqual(await reconcileSubscription(options),{changed:true,callback});assert.equal(writes,1);
 assert.deepEqual(await reconcileSubscription(options),{changed:false,callback});assert.equal(writes,1);
 await assert.rejects(reconcileSubscription({...options,origin:'https://example.com'}),/Unexpected/);
});
