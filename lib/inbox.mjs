import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,chmodSync} from 'node:fs';
import {dirname} from 'node:path';

export class Inbox {
  constructor(path) {
    if(path!==':memory:')mkdirSync(dirname(path),{recursive:true,mode:0o700});
    this.db=new DatabaseSync(path);
    if(path!==':memory:')chmodSync(path,0o600);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS conversations(sender TEXT PRIMARY KEY,history TEXT NOT NULL DEFAULT '[]',paused INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,sender TEXT NOT NULL,at INTEGER NOT NULL,text TEXT NOT NULL,media TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL DEFAULT 0,
        output TEXT,history TEXT,sent_count INTEGER NOT NULL DEFAULT 0,error TEXT,usage TEXT);
      CREATE INDEX IF NOT EXISTS events_queue ON events(state,next_at,at);
      CREATE TABLE IF NOT EXISTS sent_messages(id TEXT PRIMARY KEY,sender TEXT NOT NULL);
      UPDATE events SET state='pending' WHERE state='generating';
      UPDATE events SET state='uncertain',error='Restart during send; manual review required' WHERE state='sending';`);
    for(const [table,name,type] of [['events','quick_reply','TEXT'],['events','context','TEXT'],['events','send_attempts','INTEGER NOT NULL DEFAULT 0'],['events','progress_state',"TEXT NOT NULL DEFAULT 'none'"],['events','progress_at','INTEGER'],['conversations','context',"TEXT NOT NULL DEFAULT '{}' "]]){
      if(!this.db.prepare(`PRAGMA table_info(${table})`).all().some(c=>c.name===name))this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    }
    this.db.exec("UPDATE events SET state='uncertain',progress_state='uncertain',error='Restart during progress send; review required' WHERE progress_state='sending'");
  }
  add(messages) {
    this.db.exec('BEGIN IMMEDIATE');
    try{for(const e of messages){
      this.db.prepare('INSERT OR IGNORE INTO conversations(sender) VALUES(?)').run(e.sender);
      this.db.prepare('INSERT OR IGNORE INTO events(id,sender,at,text,media,quick_reply) VALUES(?,?,?,?,?,?)').run(e.id,e.sender,e.timestamp,e.text,JSON.stringify(e.media),e.quick_reply||null);
      const resetAt=JSON.parse(this.conversation(e.sender).context).resetAt||0;
      if(e.timestamp<=resetAt)this.db.prepare("UPDATE events SET state='reset' WHERE id=? AND state='pending'").run(e.id);
    }this.db.exec('COMMIT');}catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  next(active=[],now=Date.now()) {
    const rows=this.db.prepare(`SELECT e.* FROM events e JOIN conversations c USING(sender)
      WHERE e.state IN ('pending','ready') AND e.next_at<=? AND c.paused=0
      AND NOT EXISTS(SELECT 1 FROM events x WHERE x.sender=e.sender AND
        (x.state IN ('uncertain','failed','generating','sending') OR
         (x.state IN ('pending','ready') AND (x.at<e.at OR (x.at=e.at AND x.rowid<e.rowid)))))
      ORDER BY e.at,e.rowid LIMIT 100`).all(now);
    return rows.find(r=>!active.includes(r.sender));
  }
  update(id,fields) {
    const allowed=['state','attempts','next_at','output','history','sent_count','error','usage','context','send_attempts','progress_state','progress_at'];
    const keys=Object.keys(fields);if(keys.some(k=>!allowed.includes(k)))throw new Error('Campo inválido');
    this.db.prepare(`UPDATE events SET ${keys.map(k=>k+'=?').join(',')} WHERE id=?`).run(...keys.map(k=>fields[k]),id);
  }
  conversation(sender){return this.db.prepare('SELECT * FROM conversations WHERE sender=?').get(sender);}
  previousInboundAt(event){const resetAt=JSON.parse(this.conversation(event.sender)?.context||'{}').resetAt||0;return this.db.prepare('SELECT max(at) AS at FROM events WHERE sender=? AND at<? AND at>?').get(event.sender,event.at,resetAt)?.at||0;}
  pause(sender,paused=true){this.db.prepare('UPDATE conversations SET paused=? WHERE sender=?').run(paused?1:0,sender);}
  complete(event) {
    this.db.exec('BEGIN IMMEDIATE');
    try{this.db.prepare('UPDATE conversations SET history=? WHERE sender=?').run(event.history,event.sender);
      if(event.context)this.db.prepare('UPDATE conversations SET context=? WHERE sender=?').run(event.context,event.sender);
      this.update(event.id,{state:'sent'});this.db.exec('COMMIT');}catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  stats(){return this.db.prepare('SELECT state,count(*) AS count FROM events GROUP BY state').all();}
  close(){this.db.close();}
}
