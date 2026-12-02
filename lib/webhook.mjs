import {createServer} from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import {validSignature,incomingMessages} from './instagram.mjs';
import {externalTestPath,externalBrowserTestHtml} from './external-browser-test.mjs';
import {serveInspiration} from './inspiration.mjs';

const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function webhookServer({secret,verifyToken,accountId,inbox,onAccepted=()=>{},mediaRoot=null}) {
  if(!secret||!verifyToken)throw new Error('Faltan secretos del webhook');
  return createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    const url=new URL(req.url,'http://localhost');
    if(mediaRoot&&url.pathname.startsWith('/media/inspiration/')){try{await serveInspiration(req,res,mediaRoot);}catch{if(!res.headersSent)res.writeHead(503).end();else res.destroy();}return;}
    if(url.pathname===externalTestPath&&req.method==='GET'){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}).end(externalBrowserTestHtml);return;
    }
    if(url.pathname==='/healthz'&&req.method==='GET'){res.end('ok');return;}
    if(url.pathname!=='/webhooks/instagram'){res.writeHead(404).end();return;}
    if(req.method==='GET') {
      if(url.searchParams.get('hub.mode')==='subscribe'&&equal(url.searchParams.get('hub.verify_token'),verifyToken)){
        res.writeHead(200,{'Content-Type':'text/plain'}).end(url.searchParams.get('hub.challenge')||'');
      }else res.writeHead(403).end();return;
    }
    if(req.method!=='POST'){res.writeHead(405).end();return;}
    try{
      let size=0;const chunks=[];
      for await(const chunk of req){size+=chunk.length;if(size>1048576){res.writeHead(413).end();return;}chunks.push(chunk);}
      const raw=Buffer.concat(chunks);
      if(!validSignature(raw,req.headers['x-hub-signature-256'],secret)){res.writeHead(403).end();return;}
      let payload;try{payload=JSON.parse(raw);}catch{res.writeHead(400).end();return;}
      // Persist before acknowledgement. Ignore other accounts, echoes and read receipts.
      const messages=incomingMessages(payload,accountId);inbox.add(messages);
      res.writeHead(200).end('EVENT_RECEIVED');
      onAccepted(messages);
    }catch{if(!res.headersSent)res.writeHead(503).end();}
  });
}
