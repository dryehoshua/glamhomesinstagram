import {sendHandoffSms,fetchSmsStatus,smsReady,smsDestinationAllowed} from './handoff-sms.mjs';

// Independent of email delivery: retrying one channel never resends the other.
export class HandoffSmsQueue {
  constructor(db,{env=process.env,fetchImpl=fetch,now=Date.now}={}) {
    this.db=db;this.env=env;this.fetch=fetchImpl;this.now=now;
    db.exec(`CREATE TABLE IF NOT EXISTS human_sms_deliveries (
      request_id TEXT PRIMARY KEY, destination TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0,
      message_sid TEXT, provider_status TEXT, delivered_at INTEGER);
      CREATE INDEX IF NOT EXISTS human_sms_queue ON human_sms_deliveries(state,next_at);
      UPDATE human_sms_deliveries SET state='uncertain' WHERE state='sending';`);
    if(!db.prepare('PRAGMA table_info(human_sms_deliveries)').all().some(c=>c.name==='error_code'))db.exec('ALTER TABLE human_sms_deliveries ADD COLUMN error_code INTEGER');
    db.exec(`CREATE TABLE IF NOT EXISTS human_sms_delivery_targets (
      request_id TEXT NOT NULL, destination TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0,
      message_sid TEXT, provider_status TEXT, delivered_at INTEGER, error_code INTEGER,
      PRIMARY KEY(request_id,destination));
      CREATE INDEX IF NOT EXISTS human_sms_targets_queue ON human_sms_delivery_targets(state,next_at);
      INSERT OR IGNORE INTO human_sms_delivery_targets SELECT request_id,destination,state,created_at,attempts,next_at,message_sid,provider_status,delivered_at,error_code FROM human_sms_deliveries;
      UPDATE human_sms_delivery_targets SET state='uncertain' WHERE state='sending';`);
  }
  get(id,destination){return destination?this.db.prepare('SELECT * FROM human_sms_delivery_targets WHERE request_id=? AND destination=?').get(id,destination):this.all(id)[0];}
  all(id){return this.db.prepare('SELECT * FROM human_sms_delivery_targets WHERE request_id=? ORDER BY destination').all(id);}
  delivered(id){return this.all(id).some(r=>r.state==='delivered');}
  create(request,config){
    if(config.mode!=='live'||config.sms?.enabled!==true)return;
    if(!['pending','notified'].includes(request.state))return;
    const recipients=[...new Set(Array.isArray(config.sms.recipients)?config.sms.recipients:[config.sms.to])].filter(n=>typeof n==='string'&&/^\+[1-9]\d{7,14}$/.test(n));
    for(const destination of recipients)this.db.prepare('INSERT OR IGNORE INTO human_sms_delivery_targets(request_id,destination,created_at,state) VALUES(?,?,?,?)').run(request.id,destination,this.now(),smsDestinationAllowed(destination)?'pending':'blocked');
  }
  async process(id,config){await Promise.all(this.all(id).map(row=>this.processTarget(id,row.destination,config)));}
  async processTarget(id,destination,config){
    const row=this.get(id,destination);if(!row||!['pending','accepted'].includes(row.state)||row.next_at>this.now())return;
    if(row.state==='pending'&&!smsDestinationAllowed(row.destination)){
      this.db.prepare("UPDATE human_sms_delivery_targets SET state='blocked' WHERE request_id=? AND destination=? AND state='pending'").run(id,destination);return;
    }
    if(config.mode==='demo'){
      // No deferred demo alerts may leak out when live mode is later enabled.
      if(row.state==='pending')this.db.prepare("UPDATE human_sms_delivery_targets SET state='simulated' WHERE request_id=? AND destination=? AND state='pending'").run(id,destination);
      return;
    }
    if(config.mode!=='live'||config.sms?.enabled!==true)return;
    if(row.state==='accepted'){
      // Poll the individual message; never change existing Twilio number webhooks.
      const claimed=this.db.prepare("UPDATE human_sms_delivery_targets SET next_at=? WHERE request_id=? AND destination=? AND state='accepted' AND next_at<=?").run(this.now()+60000,id,destination,this.now());
      if(!claimed.changes)return;
      if(this.now()-row.created_at>7*86400000){this.db.prepare("UPDATE human_sms_delivery_targets SET state='unconfirmed' WHERE request_id=? AND destination=? AND state='accepted'").run(id,destination);return;}
      const result=await fetchSmsStatus(row.message_sid,{env:this.env,fetchImpl:this.fetch});
      if(result.unavailable||result.uncertain)return;
      this.db.prepare('UPDATE human_sms_delivery_targets SET state=?,provider_status=?,delivered_at=? WHERE request_id=? AND destination=? AND state=\'accepted\'').run(
        result.delivered?'delivered':result.accepted?'accepted':'failed',result.status,result.delivered?this.now():null,id,destination);
      if(result.errorCode)this.db.prepare('UPDATE human_sms_delivery_targets SET error_code=? WHERE request_id=? AND destination=?').run(result.errorCode,id,destination);
      return;
    }
    const deliveryConfig={...config,sms:{...config.sms,to:row.destination}};
    if(!smsReady(deliveryConfig,this.env))return;
    const request=this.db.prepare('SELECT * FROM human_requests WHERE id=?').get(id);
    if(!request||['simulated','demo_blocked'].includes(request.state))return;
    const claimed=this.db.prepare("UPDATE human_sms_delivery_targets SET state='sending',attempts=attempts+1 WHERE request_id=? AND destination=? AND state='pending'").run(id,destination);
    if(!claimed.changes)return;
    let result;try{result=await sendHandoffSms(deliveryConfig,request,{env:this.env,fetchImpl:this.fetch});}catch{result={uncertain:true};}
    const retry=result.retryable&&row.attempts<4;
    const state=result.delivered?'delivered':result.accepted?'accepted':result.uncertain?'uncertain':retry?'pending':'failed';
    this.db.prepare('UPDATE human_sms_delivery_targets SET state=?,message_sid=?,provider_status=?,next_at=?,delivered_at=? WHERE request_id=? AND destination=?').run(
      state,result.messageSid||null,result.status||null,this.now()+(retry?Math.min(900000,60000*2**row.attempts):60000),result.delivered?this.now():null,id,destination);
    if(result.errorCode)this.db.prepare('UPDATE human_sms_delivery_targets SET error_code=? WHERE request_id=? AND destination=?').run(result.errorCode,id,destination);
  }
  async flush(config){
    for(const row of this.db.prepare("SELECT request_id,destination FROM human_sms_delivery_targets WHERE state IN ('pending','accepted') AND next_at<=? ORDER BY next_at,created_at LIMIT 5").all(this.now()))await this.processTarget(row.request_id,row.destination,config);
  }
}
