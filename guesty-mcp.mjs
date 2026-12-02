// Launch the official pinned Guesty MCP with the API's shared token cache.
// No credentials appear in Codex config or process arguments.
import { fileURLToPath } from 'node:url';
import { GuestyClient } from './lib/guesty.mjs';

try {
  process.loadEnvFile(fileURLToPath(new URL('./.env', import.meta.url)));
  process.env.BEARER_TOKEN = await new GuestyClient().token();
  delete process.env.CLIENT_ID;
  delete process.env.CLIENT_SECRET;
  delete process.env.GUESTY_CLIENT_ID;
  delete process.env.GUESTY_CLIENT_SECRET;
  process.env.TRANSPORT = 'stdio';
  await import('./node_modules/@guestyorg/sdk/build/server/index.js');
} catch {
  console.error('Guesty MCP no pudo iniciar. Revisar .env, conexión y caché de token; no se muestran secretos.');
  process.exitCode = 1;
}
