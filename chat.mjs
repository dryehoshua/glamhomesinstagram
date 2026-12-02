import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { GlamAssistant, loadKnowledge } from './lib/assistant.mjs';
import { Catalog } from './lib/catalog.mjs';
import { GuestyClient } from './lib/guesty.mjs';
import { ConciergeTools } from './lib/concierge-tools.mjs';

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--check')) {
    const knowledge = await loadKnowledge();
    console.log(`Base de conocimiento: OK (${knowledge.length} caracteres).`);
    console.log(`API key: ${process.env.OPENAI_API_KEY?.trim() ? 'configurada; no validada con OpenAI' : 'pendiente'}.`);
    console.log(`Modelo: ${process.env.OPENAI_MODEL || 'gpt-6-luna'}.`);
    console.log('Guesty: herramientas habilitadas; Instagram: puente manual, sin webhook.');
    return;
  }
  const catalog = new Catalog(fileURLToPath(new URL('./data/glam-homes-catalog.sqlite',import.meta.url)));
  const tools = new ConciergeTools({catalog,guesty:new GuestyClient()});
  const assistant = new GlamAssistant({ apiKey: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL || 'gpt-6-luna',tools });
  if (args.length) {
    console.log(await assistant.reply(args.join(' ')));
    console.error(JSON.stringify({usage:assistant.usage}));
    catalog.close();
    return;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  console.log('Glam Homes · Chat de prueba por API de OpenAI');
  console.log('Comandos: /nuevo para borrar el contexto de esta sesión; /salir para cerrar.');
  console.log('No envía mensajes a Instagram. La conversación se mantiene solo en memoria local.\n');
  try {
    while (true) {
      let message;
      try { message = (await rl.question('Tú: ')).trim(); }
      catch (error) { if (error.code === 'ERR_USE_AFTER_CLOSE') break; throw error; }
      if (message === '/salir') break;
      if (!message) continue;
      if (message === '/nuevo') { await assistant.reset(); console.log('Conversación reiniciada.\n'); continue; }
      try { console.log(`Glam Homes: ${await assistant.reply(message)}\n`); }
      catch (error) { console.error(`No se generó respuesta: ${error.message}\n`); }
    }
  } finally { rl.close(); catalog.close(); console.error(JSON.stringify({usage:assistant.usage})); }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
