import {DatabaseSync} from 'node:sqlite';
import {writeFileSync,unlinkSync,existsSync} from 'node:fs';
const [command,sender]=process.argv.slice(2);
if(command==='pause'){writeFileSync('data/PAUSE_INSTAGRAM','paused',{mode:0o600});console.log('Respuestas pausadas.');}
else if(command==='resume'){if(existsSync('data/PAUSE_INSTAGRAM'))unlinkSync('data/PAUSE_INSTAGRAM');console.log('Respuestas reanudadas.');}
else {
 const db=new DatabaseSync('data/instagram-inbox.sqlite');
 if(command==='status')console.log(JSON.stringify({paused:existsSync('data/PAUSE_INSTAGRAM'),queue:db.prepare('SELECT state,count(*) count FROM events GROUP BY state').all(),delayedReplies:db.prepare("SELECT count(*) AS count,min(next_at) AS nextRetryAt FROM events WHERE state='ready' AND send_attempts>0").get(),conversations:db.prepare('SELECT count(*) count FROM conversations').get().count,humanRequests:db.prepare("SELECT 1 FROM sqlite_master WHERE name='human_requests'").get()?db.prepare('SELECT state,count(*) AS count FROM human_requests GROUP BY state').all():[]},null,2));
 else if(['pause-conversation','resume-conversation'].includes(command)&&/^\d+$/.test(sender||'')){
  db.prepare('UPDATE conversations SET paused=? WHERE sender=?').run(command==='pause-conversation'?1:0,sender);console.log('Conversación actualizada.');
 }else{console.error('Uso: instagram-admin.mjs status|pause|resume|pause-conversation ID|resume-conversation ID');process.exitCode=1;}
 db.close();
}
