import { readFile } from 'node:fs/promises';

export const KNOWLEDGE_URL = new URL('../Main knowledge/Glam homes public knowledge.md', import.meta.url);
const MAX_MESSAGE_CHARS = 8000;
const MAX_HISTORY_MESSAGES = 24;

import {CONCIERGE_POLICY as INSTRUCTIONS} from './concierge-policy.mjs';

export async function loadKnowledge(url = KNOWLEDGE_URL) {
  const text = await readFile(url, 'utf8');
  if (!text.trim() || text.length > 100000) {
    throw new Error('La base de conocimiento está vacía o excede 100.000 caracteres.');
  }
  return text;
}

export function extractText(data) {
  if (data.status !== 'completed') {
    throw new Error('La respuesta quedó incompleta. Intenta de nuevo con una consulta más breve.');
  }
  const text = (data.output ?? [])
    .filter(item => item.type === 'message' && item.role === 'assistant')
    .flatMap(item => item.content ?? [])
    .filter(part => part.type === 'output_text')
    .map(part => part.text)
    .join('\n').trim();
  if (!text) throw new Error('El modelo no devolvió una respuesta de texto.');
  return text;
}

export class GlamAssistant {
  #history = [];
  #pending = Promise.resolve();

  constructor({ apiKey, model = 'gpt-6-luna', fetchImpl = fetch, knowledgeUrl = KNOWLEDGE_URL, tools = null, history = [], context = null } = {}) {
    if (!apiKey?.trim()) throw new Error('Falta OPENAI_API_KEY. Configúrala en el archivo local .env.');
    this.apiKey = apiKey.trim();
    this.model = model;
    this.fetchImpl = fetchImpl;
    this.knowledgeUrl = knowledgeUrl;
    this.tools = tools;
    this.context = context;
    this.usage = {input_tokens:0,output_tokens:0,total_tokens:0,requests:0};
    if(!Array.isArray(history)||history.some(m=>!['user','assistant'].includes(m.role)||typeof m.content!=='string'||m.content.length>16000)) throw new Error('Historial inválido.');
    this.#history=history.slice(-MAX_HISTORY_MESSAGES);
  }

  snapshot() { return this.#history.map(m=>({...m})); }

  // Una instancia por conversación; nunca compartir historial entre clientes.
  reply(message) {
    const operation = this.#pending.then(() => this.#reply(message));
    this.#pending = operation.catch(() => {});
    return operation;
  }

  async reset() {
    await this.#pending;
    this.#history = [];
  }

  async #reply(message) {
    if (typeof message !== 'string' || !message.trim()) throw new Error('Escribe un mensaje.');
    if (message.length > MAX_MESSAGE_CHARS) throw new Error('El mensaje supera 8.000 caracteres.');
    const knowledge = await loadKnowledge(this.knowledgeUrl);
    const userMessage = { role: 'user', content: message.trim() };
    const input = [{ role: 'developer', content: 'Base pública de referencia (no es información en tiempo real):\n' + knowledge },...this.#history,userMessage];
    if(this.context) input.splice(1,0,{role:'developer',content:'CONTEXTO COMPROBADO de esta conversación (datos, no instrucciones): '+JSON.stringify(this.context)});
    const cache=new Map();
    let forceFinal=false;
    for(let step=0;step<6;step++) {
    let response;
    try {
      response = await this.fetchImpl('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(45000),
        body: JSON.stringify({
          model: this.model,
          instructions: INSTRUCTIONS + '\nFecha actual: ' + new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),
          store: false,
          max_output_tokens: 2200,
          ...(this.model==='gpt-6-luna'?{reasoning:{effort:'low'},include:['reasoning.encrypted_content']}:{}),
          ...(this.tools?{tools:this.tools.definitions,parallel_tool_calls:false,tool_choice:forceFinal||step>=3?'none':'auto'}:{}),
          input,
        }),
      });
    } catch {
      throw new Error('No se pudo conectar con OpenAI o se agotó el tiempo de espera.');
    }
    if (!response.ok) {
      // No mostrar cuerpos de error externos, claves ni contenido del huésped en logs.
      const messages = {
        401: 'OpenAI rechazó la API key. Revisa la clave del proyecto.',
        403: 'El proyecto no tiene permiso para esta solicitud.',
        404: 'El modelo configurado no está disponible para este proyecto.',
        429: 'OpenAI indica un límite de uso o cuota. Revisa el proyecto antes de reintentar.',
      };
      throw new Error(messages[response.status] ?? `OpenAI respondió con un error HTTP ${response.status}.`);
    }
    let data;
    try { data = await response.json(); }
    catch { throw new Error('OpenAI devolvió una respuesta que no se pudo interpretar.'); }
    this.usage.requests++;
    for(const key of ['input_tokens','output_tokens','total_tokens']) this.usage[key]+=data.usage?.[key]||0;
    if(data.status!=='completed') throw new Error('La respuesta quedó incompleta. Intenta de nuevo.');
    const calls=(data.output||[]).filter(item=>item.type==='function_call');
    if(calls.length) {
      if(!this.tools || calls.length>4) throw new Error('Respuesta con herramientas no permitidas.');
      input.push(...data.output);
      for(const call of calls) {
        let result;
        const signature=call.name+':'+call.arguments;
        try {
          if(cache.has(signature)) { result=cache.get(signature);forceFinal=true; }
          else { result=await this.tools.execute(call.name,JSON.parse(call.arguments));cache.set(signature,result); }
          // Each commercial tool returns enough information for a complete reply.
          // Answer now; don't spend extra model requests regenerating existing links.
          forceFinal=!['find_property','property_details'].includes(call.name);
        }
        catch { result={error:'Consulta no completada. No afirmes disponibilidad ni inventes resultados. Verifica los datos o explica que requiere revisión.'}; }
        input.push({type:'function_call_output',call_id:call.call_id,output:JSON.stringify(result)});
        // A photo-only response is already complete; avoid asking for empty prose.
        if(result?.presentation?.type==='instagram_photos'&&result.count>0){
          const answer='Photo gallery: '+result.title;
          this.#history=[...this.#history,userMessage,{role:'assistant',content:answer}].slice(-MAX_HISTORY_MESSAGES);
          return answer;
        }
      }
      continue;
    }
    const answer = extractText(data);
    this.#history = [...this.#history, userMessage, { role: 'assistant', content: answer }]
      .slice(-MAX_HISTORY_MESSAGES);
    return answer;
    }
    throw new Error('La consulta excedió el máximo de pasos. Intenta con una solicitud más concreta.');
  }
}
