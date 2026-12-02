import {createHmac,timingSafeEqual} from 'node:crypto';

export function validSignature(body, signature, secret) {
  if (!secret || typeof signature!=='string' || !/^sha256=[a-f0-9]{64}$/.test(signature)) return false;
  return timingSafeEqual(createHmac('sha256',secret).update(body).digest(),Buffer.from(signature.slice(7),'hex'));
}

export function incomingMessages(payload, accountId, now=Date.now()) {
  const result=[];
  if(payload?.object!=='instagram') return result;
  for(const entry of payload.entry||[]) {
    if(String(entry.id)!==accountId) continue;
    for(const event of entry.messaging||[]) {
      if(event.message?.is_echo || String(event.sender?.id)===accountId) continue;
      if(String(event.recipient?.id)!==accountId || !/^\d+$/.test(event.sender?.id||'')) continue;
      const postback=event.postback;
      if(postback&&!/^GH_SELECT_V1:[a-f0-9]{24}$/.test(postback.payload||''))continue;
      const mid=event.message?.mid||postback?.mid;
      const timestamp=Number(event.timestamp);
      if(!mid || typeof mid!=='string' || !Number.isFinite(timestamp) || timestamp>now+300000) continue;
      if(event.message?.is_deleted || event.message?.is_unsupported) continue;
      const text=postback?'Choose villa':event.message?.text;
      const attachments=event.message?.attachments||[];
      if(typeof text!=='string' && !attachments.length) continue;
      result.push({id:mid,sender:String(event.sender.id),timestamp,
        text:typeof text==='string'?text.slice(0,8000):'',
        quick_reply:postback?.payload||(typeof event.message?.quick_reply?.payload==='string'?event.message.quick_reply.payload.slice(0,128):null),
        media:attachments.map(a=>a.type).filter(t=>typeof t==='string').slice(0,10)});
    }
  }
  return result;
}

export function splitText(text, max=900) {
  const chunks=[]; let remaining=String(text).trim();
  while(Buffer.byteLength(remaining,'utf8')>max) {
    let boundary=0,bytes=0;
    for(const char of remaining){if(bytes+Buffer.byteLength(char)>max)break;bytes+=Buffer.byteLength(char);boundary+=char.length;}
    let cut=remaining.lastIndexOf('\n',boundary);
    if(cut<boundary/3) cut=remaining.lastIndexOf(' ',boundary);
    if(cut<1) cut=boundary;
    chunks.push(remaining.slice(0,cut));remaining=remaining.slice(cut).trimStart();
  }
  if(remaining) chunks.push(remaining);
  return chunks;
}

export function rejectedRateLimit(error){return !error.uncertain&&[400,403,429].includes(error.status)&&[4,17,32,613].includes(error.code);}

export class InstagramClient {
  constructor({token,accountId,version='v27.0',fetchImpl=fetch}) {
    if(!token || !/^\d+$/.test(accountId) || !/^v\d+\.\d+$/.test(version)) throw new Error('Configuración de Instagram incompleta.');
    Object.assign(this,{token,accountId,version,fetchImpl});
  }
  async request(path,{method='GET',body}={}) {
    let response;
    try {response=await this.fetchImpl(`https://graph.facebook.com/${this.version}/${this.accountId}${path}`,{
      method,headers:{Authorization:`Bearer ${this.token}`,'Content-Type':'application/json'},
      ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});}
    catch {const e=new Error('Meta: resultado de red desconocido');e.uncertain=method==='POST';throw e;}
    let data;try{data=await response.json();}catch{const e=new Error('Meta: respuesta ilegible');e.uncertain=method==='POST';throw e;}
    if(!response.ok || data.error){const e=new Error(`Meta HTTP ${response.status} code ${data.error?.code||0}`);e.status=response.status;e.code=data.error?.code;e.subcode=data.error?.error_subcode;e.retryAfter=Number(response.headers.get('retry-after'))||0;try{const u=JSON.parse(response.headers.get('x-app-usage')||'{}');e.rateUsage=Object.fromEntries(['call_count','total_cputime','total_time'].filter(k=>Number.isFinite(u[k])).map(k=>[k,u[k]]));}catch{}e.limitScope=/application request limit/i.test(data.error?.message||'')?'application':/user request limit/i.test(data.error?.message||'')?'user':'unspecified';e.uncertain=method==='POST'&&response.status>=500;throw e;}
    return data;
  }
  identity(){return this.request('?fields=id,username');}
  async userProfile(recipient){
    if(!/^\d+$/.test(recipient))return null;
    try{
      const r=await this.fetchImpl(`https://graph.facebook.com/${this.version}/${recipient}?fields=username`,{headers:{Authorization:`Bearer ${this.token}`},redirect:'error',signal:AbortSignal.timeout(3000)});
      const data=await r.json();
      return r.ok&&typeof data.username==='string'&&/^[a-zA-Z0-9_.]{1,30}$/.test(data.username)?{username:data.username}:null;
    }catch{return null;}
  }
  async uploadAttachment(type,{url,file,name='media.mp4'}={}){
    if(!['image','video'].includes(type))throw Error('Unsupported media');
    let body,headers={Authorization:`Bearer ${this.token}`};
    if(file){body=new FormData();body.set('platform','instagram');body.set('message',JSON.stringify({attachment:{type,payload:{is_reusable:true}}}));body.set('filedata',new Blob([file],{type:type==='video'?'video/mp4':'image/jpeg'}),name);}
    else {headers['Content-Type']='application/json';body=JSON.stringify({platform:'instagram',message:{attachment:{type,payload:{url,is_reusable:true}}}});}
    const r=await this.fetchImpl(`https://graph.facebook.com/${this.version}/${this.accountId}/message_attachments`,{method:'POST',headers,body,signal:AbortSignal.timeout(60000)});
    const data=await r.json();if(!r.ok||!data.attachment_id)throw Error(`Meta attachment HTTP ${r.status} code ${data.error?.code||0}`);return String(data.attachment_id);
  }
  send(recipient,message){
    if(!/^\d+$/.test(recipient))throw new Error('Destinatario inválido');
    return this.request('/messages',{method:'POST',body:{recipient:{id:recipient},message}});
  }
}
