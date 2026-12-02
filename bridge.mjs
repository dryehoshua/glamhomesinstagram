// Manual transport adapter: produce a reply; the operator sends it through Instagram.
import {readFile,writeFile,mkdir,rename,rm,appendFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {Catalog} from './lib/catalog.mjs';
import {GuestyClient} from './lib/guesty.mjs';
import {ConciergeTools} from './lib/concierge-tools.mjs';
import {GlamAssistant} from './lib/assistant.mjs';

const root=fileURLToPath(new URL('./',import.meta.url));
const [conversation,eventId,...words]=process.argv.slice(2);
let catalog,lock;
try {
  if(!conversation||!eventId||!words.length) throw new Error('Uso: bridge.mjs cuenta:conversacion id-mensaje "texto"');
  const dir=root+'data/conversations/'; await mkdir(dir,{recursive:true,mode:0o700});
  const file=dir+createHash('sha256').update(conversation).digest('hex')+'.json';
  const lockPath=file+'.lock'; await mkdir(lockPath,{mode:0o700});lock=lockPath;
  let state={history:[],events:[]};
  try {state=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT') throw e;}
  const cached=state.events.find(e=>e.id===eventId);
  if(cached) {console.log(JSON.stringify({...cached,reused:true,sendStatus:'not_sent_by_script'}));}
  else {
    catalog=new Catalog(root+'data/glam-homes-catalog.sqlite');
    const assistant=new GlamAssistant({apiKey:process.env.OPENAI_API_KEY,model:process.env.OPENAI_MODEL||'gpt-6-luna',
      tools:new ConciergeTools({catalog,guesty:new GuestyClient()}),history:state.history});
    const start=performance.now();
    const reply=(await assistant.reply(words.join(' '))).replace(/\*\*([^*]+)\*\*/g,'$1');
    const result={id:eventId,reply,usage:assistant.usage,elapsedMs:Math.round(performance.now()-start),generatedAt:new Date().toISOString()};
    state={history:assistant.snapshot(),events:[...state.events,result].slice(-100)};
    await writeFile(file+'.tmp',JSON.stringify(state),{mode:0o600});await rename(file+'.tmp',file);
    await mkdir(root+'logs',{recursive:true,mode:0o700});
    await appendFile(root+'logs/usage.jsonl',JSON.stringify({at:result.generatedAt,model:assistant.model,elapsedMs:result.elapsedMs,...assistant.usage})+'\n',{mode:0o600});
    console.log(JSON.stringify({...result,sendStatus:'not_sent_by_script'},null,2));
  }
}catch(e){console.error(e.code==='EEXIST'?'La conversación está procesando otro mensaje.':e.message);process.exitCode=1;}
finally{catalog?.close();if(lock) await rm(lock,{recursive:true,force:true});}
