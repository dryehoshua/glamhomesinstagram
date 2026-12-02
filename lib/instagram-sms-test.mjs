import {sendHandoffSms,fetchSmsStatus} from './handoff-sms.mjs';
import {requestsHuman} from './handoff.mjs';
import {handoffSummary} from './handoff-context.mjs';

// Explicit, single-use owner tests. Does not activate production notifications.
export class InstagramSmsTest {
  constructor(db,{accountUsername,env=process.env,fetchImpl=fetch,now=Date.now}={}){
    Object.assign(this,{db,accountUsername,env,fetchImpl,now});
    db.exec(`CREATE TABLE IF NOT EXISTS instagram_sms_tests (
      id TEXT PRIMARY KEY, account_username TEXT NOT NULL, sender TEXT NOT NULL,
      destination TEXT NOT NULL, contact_name TEXT NOT NULL, contact_phone TEXT NOT NULL,
      armed_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'armed',
      event_id TEXT UNIQUE, message_sid TEXT, provider_status TEXT, next_at INTEGER NOT NULL DEFAULT 0);
      UPDATE instagram_sms_tests SET state='uncertain' WHERE state='sending';`);
    for(const name of ['error_code','http_status'])if(!db.prepare('PRAGMA table_info(instagram_sms_tests)').all().some(c=>c.name===name))db.exec('ALTER TABLE instagram_sms_tests ADD COLUMN '+name+' INTEGER');
  }
  async handle(event,generated){
    const recovery=generated.context?.serviceRecovery;
    if(!['collecting','ready'].includes(recovery?.stage)||recovery.attempts<2)return null;
    if(!requestsHuman(event.text,generated.context)&&!/(call me|llamenme|llámenme|que me llamen|recibir una llamada|quiero una llamada)/i.test(event.text))return null;
    const row=this.db.prepare("SELECT * FROM instagram_sms_tests WHERE account_username=? AND sender=? AND state='armed' AND armed_at<=? AND expires_at>? ORDER BY armed_at LIMIT 1").get(this.accountUsername,event.sender,event.at,this.now());
    if(!row)return null;
    const claim=this.db.prepare("UPDATE instagram_sms_tests SET state='sending',event_id=? WHERE id=? AND state='armed'").run(event.id,row.id);
    if(!claim.changes)return null;
    const draft=generated.context?.bookingDraft,selected=generated.context?.selected;
    const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d));
    const date=d=>new Intl.DateTimeFormat('es-MX',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'}).format(new Date(d+'T12:00:00Z'));
    const details=[];
    const summary=handoffSummary(generated.context,generated.history||[]);
    const collaboration=/colaboracion/.test(summary);
    if(collaboration)details.push(summary);
    else{
      if(validDate(draft?.checkIn)&&validDate(draft?.checkOut))details.push('Fechas consultadas: '+date(draft.checkIn)+' al '+date(draft.checkOut));
      if(Number.isInteger(draft?.guests)&&draft.guests>0)details.push('Huespedes: '+draft.guests);
      if(selected?.listingId===draft?.listingId&&typeof selected?.title==='string')details.push('Villa consultada: '+selected.title.replace(/[\p{C}\r\n]/gu,' ').slice(0,150));
    }
    let result;
    try{
      result=await sendHandoffSms({mode:'live',sms:{enabled:true,to:row.destination}},
        {id:row.id,callback_name:row.contact_name,callback_phone:row.contact_phone},
        {env:this.env,fetchImpl:async(url,options)=>{
          const body=new URLSearchParams(options.body);
          body.set('Body','PRUEBA - '+body.get('Body')+'\n'+[...details,'Contexto del chat; no es una reserva confirmada.'].join('\n'));
          return this.fetchImpl(url,{...options,body:body.toString()});
        }});
    }catch{result={uncertain:true};}
    const state=result.delivered?'delivered':result.accepted?'accepted':result.uncertain?'uncertain':'failed';
    this.db.prepare('UPDATE instagram_sms_tests SET state=?,message_sid=?,provider_status=?,next_at=? WHERE id=?').run(state,result.messageSid||null,result.status||null,this.now()+30000,row.id);
    this.db.prepare('UPDATE instagram_sms_tests SET error_code=?,http_status=? WHERE id=?').run(result.errorCode||null,result.httpStatus||null,row.id);
    const es=generated.context.language==='es';
    const question=(generated.output||[]).filter(m=>m.text).map(m=>m.text).join(' ');
    const intro=result.accepted?(es?'He registrado su solicitud y enviado el aviso al equipo.':'I’ve recorded your request and sent the notification to our team.'):(es?'He registrado su solicitud; el aviso al equipo está pendiente.':'I’ve recorded your request; the notification to our team is pending.');
    return {id:row.id,reply:[intro,question].filter(Boolean).join(' ')};
  }
  async flush(){
    this.db.prepare("UPDATE instagram_sms_tests SET state='expired' WHERE state='armed' AND expires_at<=?").run(this.now());
    for(const row of this.db.prepare("SELECT * FROM instagram_sms_tests WHERE account_username=? AND state='accepted' AND next_at<=? LIMIT 5").all(this.accountUsername,this.now())){
      const claim=this.db.prepare("UPDATE instagram_sms_tests SET next_at=? WHERE id=? AND state='accepted' AND next_at<=?").run(this.now()+60000,row.id,this.now());if(!claim.changes)continue;
      if(this.now()>row.expires_at+86400000){this.db.prepare("UPDATE instagram_sms_tests SET state='unconfirmed' WHERE id=? AND state='accepted'").run(row.id);continue;}
      const r=await fetchSmsStatus(row.message_sid,{env:this.env,fetchImpl:this.fetchImpl});
      if(r.unavailable||r.uncertain)continue;
      this.db.prepare("UPDATE instagram_sms_tests SET state=?,provider_status=? WHERE id=? AND state='accepted'").run(r.delivered?'delivered':r.accepted?'accepted':'failed',r.status,row.id);
      if(r.errorCode)this.db.prepare('UPDATE instagram_sms_tests SET error_code=? WHERE id=?').run(r.errorCode,row.id);
    }
  }
}
