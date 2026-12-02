import {readFile,unlink} from 'node:fs/promises';
import {lookup,Resolver} from 'node:dns';
import {get} from 'node:https';
import {randomUUID} from 'node:crypto';

// A local resolver can cache NXDOMAIN while a newly created tunnel already exists publicly.
// Resolve only our own quick-tunnel probes via Cloudflare when the OS lookup fails.
export function tunnelLookup(host,options,callback){
 lookup(host,options,(error,address,family)=>{
  if(!error||!['ENOTFOUND','EAI_AGAIN'].includes(error.code)||quickTunnelOrigin('https://'+host)!=='https://'+host){callback(error,address,family);return;}
  const resolver=new Resolver({timeout:2000,tries:1});resolver.setServers(['1.1.1.1','1.0.0.1']);
  resolver.resolve4(host,(fallbackError,addresses)=>{
   if(fallbackError||!addresses?.length){callback(error);return;}
   if(options?.all)callback(null,addresses.map(address=>({address,family:4})));
   else callback(null,addresses[0],4);
  });
 });
}
export async function probeTunnel(origin,verifyToken){
 if(quickTunnelOrigin(origin)!==origin)throw new Error('Unexpected tunnel origin');
 const challenge=randomUUID();const url=new URL('/webhooks/instagram',origin);
 url.search=new URLSearchParams({'hub.mode':'subscribe','hub.verify_token':verifyToken,'hub.challenge':challenge}).toString();
 return new Promise((resolve,reject)=>{
  const req=get(url,{lookup:tunnelLookup,signal:AbortSignal.timeout(10000)},res=>{
   let body='';res.setEncoding('utf8');res.on('data',chunk=>{body+=chunk;if(body.length>4096)req.destroy(new Error('Unexpected challenge response'));});
   res.on('error',reject);res.on('end',()=>resolve(res.statusCode===200&&body===challenge));
  });req.on('error',reject);
 });
}

export function quickTunnelOrigin(text){
  const value=String(text).match(/https:\/\/[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com(?=[\s/|]|$)/)?.[0];
  return value||null;
}
export async function clearDeadLock(path){
  let pid;try{pid=Number(await readFile(path,'utf8'));}catch(e){if(e.code==='ENOENT')return;throw e;}
  if(!Number.isSafeInteger(pid)||pid<=1)throw new Error('Invalid worker lock');
  try{process.kill(pid,0);throw new Error('Worker still running');}
  catch(e){if(e.code!=='ESRCH')throw e;}
  await unlink(path);
}
export async function reconcileSubscription({origin,appId,secret,verifyToken,version='v27.0',fetchImpl=fetch,requiredFields=['messages','messaging_postbacks']}){
  if(quickTunnelOrigin(origin)!==origin)throw new Error('Unexpected tunnel origin');
  const endpoint=`https://graph.facebook.com/${version}/${appId}/subscriptions`;
  const headers={Authorization:`Bearer ${appId}|${secret}`};
  async function request(method,body){
    const response=await fetchImpl(endpoint,{method,headers:{...headers,...(body?{'Content-Type':'application/x-www-form-urlencoded'}:{})},body,signal:AbortSignal.timeout(20000)});
    const data=await response.json();if(!response.ok||data.error)throw new Error(`Meta subscription HTTP ${response.status} code ${data.error?.code||0}`);return data;
  }
  const previous=(await request('GET')).data?.find(s=>s.object==='instagram');
  const callback=origin+'/webhooks/instagram';
  const previousFields=previous?.fields?.map(f=>f.name)||['messages'];
  const fields=[...new Set([...previousFields,...requiredFields])];
  if(!fields.includes('messages'))throw new Error('Messages subscription missing; operator review required');
  if(previous?.callback_url===callback&&previous.active&&requiredFields.every(f=>previousFields.includes(f)))return {changed:false,callback};
  const data=await request('POST',new URLSearchParams({object:'instagram',callback_url:callback,verify_token:verifyToken,fields:fields.join(',')}));
  if(!data.success)throw new Error('Meta did not confirm callback update');
  const verified=(await request('GET')).data?.find(s=>s.object==='instagram');
  if(verified?.callback_url!==callback||!verified.active||!requiredFields.every(f=>verified.fields?.some(x=>x.name===f)))throw new Error('Callback verification failed');
  return {changed:true,callback};
}
