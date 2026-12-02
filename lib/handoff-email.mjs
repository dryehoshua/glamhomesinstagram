import {spawn} from 'node:child_process';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const validEmail=value=>typeof value==='string'&&/^[^\s<>\r\n@]+@[^\s<>\r\n@]+\.[^\s<>\r\n@]+$/.test(value);
export function emailReady(config,env=process.env){return validEmail(config.emailTo)&&validEmail(config.emailFrom)&&!!env.HANDOFF_SMTP_HOST&&!!env.HANDOFF_SMTP_USER&&!!env.HANDOFF_SMTP_PASSWORD;}
export function emailPayload(config,request,env=process.env){
 if(!emailReady(config,env))throw Error('Email delivery not configured');
 const text=[request.parent_request_id?'Actualización de datos para atención humana en Instagram.':'Solicitud de atención humana en Instagram.',
 'Usuario (ID de Instagram): '+request.sender,'Motivo: '+request.reason,
 request.callback_phone?'Nombre: '+request.callback_name+'\nTeléfono para llamar: '+request.callback_phone:'Nombre y teléfono: pendientes de recopilar.',
 request.staff_summary?'Resumen: '+request.staff_summary:'',
 'Bandeja: https://www.instagram.com/direct/inbox/','Referencia: '+(request.parent_request_id||request.id)].filter(Boolean).join('\n');
 return {to:config.emailTo,from:config.emailFrom,host:env.HANDOFF_SMTP_HOST,port:Number(env.HANDOFF_SMTP_PORT||465),user:env.HANDOFF_SMTP_USER,password:env.HANDOFF_SMTP_PASSWORD,messageId:'<'+createHash('sha256').update(request.id).digest('hex')+'@glamhomes-instagram.local>',text};
}
export async function sendHandoffEmail(config,request){const data=emailPayload(config,request);if(![465,587].includes(data.port))throw Error('SMTP must use TLS');return new Promise(resolve=>{
 const python=process.env.HANDOFF_PYTHON||'/Users/glamhomesai/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3';
 const child=spawn(python,[fileURLToPath(new URL('../scripts/send-handoff-email.py',import.meta.url))],{stdio:['pipe','pipe','pipe']});let stdout='';const timer=setTimeout(()=>{child.kill('SIGTERM');resolve({accepted:false,uncertain:true});},20000);
 child.stdout.on('data',chunk=>{if(stdout.length<4096)stdout+=chunk;});child.stderr.resume();child.on('error',()=>{clearTimeout(timer);resolve({accepted:false,uncertain:true});});child.on('close',()=>{clearTimeout(timer);try{resolve(JSON.parse(stdout));}catch{resolve({accepted:false,uncertain:true});}});child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(data));
 });}
