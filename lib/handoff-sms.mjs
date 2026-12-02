// Transport only. The durable queue must persist the result before any retry.
import {createHash} from 'node:crypto';

const phone = value => typeof value === 'string' && /^\+[1-9]\d{7,14}$/.test(value);
const sid = (value, prefix) => typeof value === 'string' && new RegExp('^'+prefix+'[a-fA-F0-9]{32}$').test(value);
const statuses = new Set(['accepted','scheduled','queued','sending','sent','delivered','failed','undelivered','canceled']);

// Owner's current scope: staff alerts only to Mexico. The US sender is unchanged.
export function smsDestinationAllowed(value){return phone(value)&&value.startsWith('+52');}

function credentials(env) {
  if (!sid(env.TWILIO_ACCOUNT_SID, 'AC')) return null;
  if (sid(env.TWILIO_API_KEY_SID, 'SK') && env.TWILIO_API_KEY_SECRET)
    return [env.TWILIO_API_KEY_SID, env.TWILIO_API_KEY_SECRET];
  if (env.TWILIO_AUTH_TOKEN) return [env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN];
  return null;
}

export function smsReady(config, env=process.env) {
  return config.mode === 'live' && config.sms?.enabled === true &&
    smsDestinationAllowed(config.sms.to) && !!credentials(env) &&
    (sid(env.TWILIO_MESSAGING_SERVICE_SID, 'MG') || phone(env.TWILIO_FROM));
}

export function smsAlertBody(request) {
  const reference = createHash('sha256').update(String(request.parent_request_id||request.id)).digest('hex').slice(0,12);
  // Only contact details explicitly collected for the requested callback, never raw messages.
  const name = typeof request.callback_name === 'string' ? request.callback_name.replace(/[\p{C}\r\n]/gu,' ').replace(/\s+/g,' ').trim().slice(0,80) : '';
  const contact = phone(request.callback_phone) ? '\nCliente: '+(name || 'Nombre no indicado')+'\nLlamar: '+request.callback_phone : '';
  const intro=request.parent_request_id?'Glam Homes: datos de contacto actualizados.':'Glam Homes: solicitud de atencion humana.';
  const details=typeof request.staff_summary==='string'?request.staff_summary.replace(/[\p{C}\r\n]/gu,' ').slice(0,400):'';
  return intro+(contact||'\nNombre y telefono: pendientes de recopilar.')+(details?'\n'+details:'')+'\nInstagram: https://www.instagram.com/direct/inbox/\nRef: '+reference;
}

function headers(env) {
  return {Authorization:'Basic '+Buffer.from(credentials(env).join(':')).toString('base64'),
    'Content-Type':'application/x-www-form-urlencoded'};
}

function messageResult(data) {
  if (!sid(data?.sid, 'SM') || !statuses.has(data.status)) return {accepted:false,uncertain:true};
  return {accepted:!['failed','undelivered','canceled'].includes(data.status),
    delivered:data.status === 'delivered', messageSid:data.sid, status:data.status,
    ...(Number.isInteger(data.error_code)?{errorCode:data.error_code}:{})};
}

export async function sendHandoffSms(config, request, {env=process.env,fetchImpl=fetch}={}) {
  if (!smsReady(config,env)) return {accepted:false,disabled:true};
  const body = new URLSearchParams({To:config.sms.to,Body:(config.sms.testLabel?'PRUEBA - ':'')+smsAlertBody(request)});
  if (sid(env.TWILIO_MESSAGING_SERVICE_SID,'MG')) body.set('MessagingServiceSid',env.TWILIO_MESSAGING_SERVICE_SID);
  else body.set('From',env.TWILIO_FROM);
  try {
    const response = await fetchImpl('https://api.twilio.com/2010-04-01/Accounts/'+env.TWILIO_ACCOUNT_SID+'/Messages.json',
      {method:'POST',headers:headers(env),body:body.toString(),redirect:'error',signal:AbortSignal.timeout(12000)});
    if (!response.ok) {
      let data;try{data=await response.json();}catch{}
      const diagnostic={...(Number.isInteger(data?.code)?{errorCode:data.code}:{}),...(sid(data?.sid,'SM')?{messageSid:data.sid}: {})};
      if(response.status===429)return {accepted:false,retryable:true,...diagnostic};
      return {accepted:false,uncertain:response.status >= 500,httpStatus:response.status,...diagnostic};
    }
    return messageResult(await response.json());
  } catch {
    // A timeout may occur after Twilio accepted the SMS. Never blindly resend.
    return {accepted:false,uncertain:true};
  }
}

export async function fetchSmsStatus(messageSid,{env=process.env,fetchImpl=fetch}={}) {
  if (!sid(messageSid,'SM') || !credentials(env)) return {unavailable:true};
  try {
    const response = await fetchImpl('https://api.twilio.com/2010-04-01/Accounts/'+env.TWILIO_ACCOUNT_SID+'/Messages/'+messageSid+'.json',
      {method:'GET',headers:headers(env),redirect:'error',signal:AbortSignal.timeout(12000)});
    if (!response.ok) return {unavailable:true,httpStatus:response.status};
    const data = await response.json();
    if (data.sid !== messageSid) return {unavailable:true};
    return messageResult(data);
  } catch { return {unavailable:true}; }
}
