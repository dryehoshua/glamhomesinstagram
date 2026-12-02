// Administrative reset only. Stop the worker gracefully before calling this function.
// Audit rows and message IDs remain intact to prevent webhook/SMS replays.
export function resetConversation(db,sender,now=Date.now()){
 db.exec('BEGIN IMMEDIATE');
 try{
  if(!db.prepare('SELECT 1 FROM conversations WHERE sender=?').get(sender))throw Error('Unknown conversation');
  const exists=table=>!!db.prepare('SELECT 1 FROM sqlite_master WHERE type=\'table\' AND name=?').get(table);
  if(db.prepare("SELECT 1 FROM events WHERE sender=? AND (state IN ('generating','sending') OR progress_state='sending')").get(sender))throw Error('Conversation still active');
  if(exists('human_requests')){
   if(db.prepare("SELECT 1 FROM human_requests WHERE sender=? AND state='sending'").get(sender))throw Error('Notification still active');
   for(const table of ['human_sms_deliveries','human_sms_delivery_targets'])if(exists(table)){
    if(db.prepare(`SELECT 1 FROM ${table} WHERE state='sending' AND request_id IN (SELECT id FROM human_requests WHERE sender=?)`).get(sender))throw Error('SMS still active');
    db.prepare(`UPDATE ${table} SET state='cancelled' WHERE state='pending' AND request_id IN (SELECT id FROM human_requests WHERE sender=?)`).run(sender);
   }
   db.prepare("UPDATE human_requests SET state='cancelled' WHERE sender=? AND state='pending'").run(sender);
  }
  if(exists('instagram_sms_tests')){
   if(db.prepare("SELECT 1 FROM instagram_sms_tests WHERE sender=? AND state='sending'").get(sender))throw Error('SMS test still active');
   db.prepare("UPDATE instagram_sms_tests SET state='cancelled' WHERE sender=? AND state='armed'").run(sender);
  }
  db.prepare("UPDATE events SET state='reset' WHERE sender=? AND state IN ('pending','ready','failed','uncertain')").run(sender);
  db.prepare("UPDATE conversations SET history='[]',context=?,paused=0 WHERE sender=?").run(JSON.stringify({resetAt:now}),sender);
  db.exec('COMMIT');
  return {resetAt:now};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
