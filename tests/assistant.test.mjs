import test from 'node:test';
import assert from 'node:assert/strict';
import { GlamAssistant, extractText } from '../lib/assistant.mjs';

function success(text = 'Glam Homes es una empresa familiar fundada en 2019.') {
  return new Response(JSON.stringify({ status: 'completed', output: [
    { type: 'reasoning', summary: [] },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] },
  ] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

test('incluye conocimiento y contexto, pero mantiene conversaciones separadas y permite reiniciar', async () => {
  const requests = [];
  const fetchImpl = async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(options.headers.Authorization, 'Bearer test-key');
    requests.push(JSON.parse(options.body));
    return success();
  };
  const a = new GlamAssistant({ apiKey: 'test-key', fetchImpl });
  const b = new GlamAssistant({ apiKey: 'test-key', fetchImpl });
  await a.reply('¿Cuál es su historia?');
  await a.reply('¿En qué año?');
  assert.equal(requests[0].store, false);
  assert.match(requests[0].input[0].content, /2019/);
  assert.match(requests[0].input[0].content, /39/);
  assert.match(requests[0].input[0].content, /60/);
  assert.equal(requests[1].input[1].content, '¿Cuál es su historia?');
  await b.reply('Hola');
  assert.equal(requests[2].input.length, 2);
  await a.reset();
  await a.reply('Nueva consulta');
  assert.equal(requests[3].input.length, 2);
});

test('los errores no contaminan el historial ni exponen cuerpos de respuesta', async () => {
  let calls = 0;
  const requests = [];
  const a = new GlamAssistant({ apiKey: 'test-key', fetchImpl: async (_, options) => {
    requests.push(JSON.parse(options.body));
    return ++calls === 1 ? new Response('secret-provider-error', { status: 429 }) : success();
  } });
  await assert.rejects(a.reply('Fallará'), error => /cuota/.test(error.message) && !/secret/.test(error.message));
  await a.reply('Otra pregunta');
  assert.equal(requests[1].input.length, 2);
});

test('rechaza entradas inválidas antes de llamar a OpenAI', async () => {
  assert.throws(() => new GlamAssistant(), /OPENAI_API_KEY/);
  const a = new GlamAssistant({ apiKey: 'test-key', fetchImpl: () => assert.fail('No debe llamar a la API') });
  await assert.rejects(a.reply(''), /Escribe/);
  await assert.rejects(a.reply('x'.repeat(8001)), /8.000/);
});

test('no publica respuestas incompletas ni sin texto', () => {
  assert.throws(() => extractText({ status: 'incomplete', output: [] }), /incompleta/);
  assert.throws(() => extractText({ status: 'completed', output: [] }), /texto/);
});

test('serializa mensajes simultáneos y limita el contexto a 12 intercambios completos', async () => {
  const requests = [];
  const a = new GlamAssistant({ apiKey: 'test-key', fetchImpl: async (_, options) => {
    requests.push(JSON.parse(options.body));
    return success('Respuesta');
  } });
  await Promise.all(Array.from({ length: 15 }, (_, i) => a.reply(`Mensaje ${i}`)));
  assert.equal(requests[1].input[1].content, 'Mensaje 0');
  const last = requests.at(-1).input;
  assert.equal(last.length, 26);
  assert.equal(last[1].role, 'user');
  assert.equal(last[1].content, 'Mensaje 2');
  assert.equal(last.at(-1).content, 'Mensaje 14');
});

test('presenta error de red sin filtrar detalles del proveedor', async () => {
  const a = new GlamAssistant({ apiKey: 'test-key', fetchImpl: async () => { throw new Error('secret-key-details'); } });
  await assert.rejects(a.reply('Hola'), error => /conectar/.test(error.message) && !/secret/.test(error.message));
});

test('photo-only tool result completes without requiring a second empty model message',async()=>{
 let calls=0;const a=new GlamAssistant({apiKey:'test-key',tools:{definitions:[],execute:async()=>({title:'Villa Indigo',count:5,presentation:{type:'instagram_photos'}})},fetchImpl:async()=>{calls++;return Response.json({status:'completed',output:[{type:'function_call',name:'property_photos',arguments:'{}',call_id:'photo'}]});}});
 assert.equal(await a.reply('Photos please'),'Photo gallery: Villa Indigo');assert.equal(calls,1);assert.equal(a.snapshot().length,2);
});
