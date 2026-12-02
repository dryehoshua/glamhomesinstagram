import { GuestyClient } from './lib/guesty.mjs';
import { Catalog } from './lib/catalog.mjs';
import { fileURLToPath } from 'node:url';

const client = new GuestyClient();
try {
  const command = process.argv[2] || 'check';
  if (command === 'check') {
    const data = await client.get('/listings', { fields: '_id', limit: 1 });
    if (!Array.isArray(data.results)) throw new Error('Respuesta de catálogo inválida.');
    console.log(JSON.stringify({ authenticated: true, listingsReadable: true, sampleCount: data.results.length }));
  } else if (command === 'sync') {
    const rows = await client.listings();
    if (!rows.length) throw new Error('Guesty devolvió inventario vacío; se conserva el catálogo anterior.');
    const catalog = new Catalog(fileURLToPath(new URL('./data/glam-homes-catalog.sqlite', import.meta.url)));
    try { console.log(JSON.stringify(catalog.syncGuesty(rows), null, 2)); } finally { catalog.close(); }
  } else throw new Error('Usar check o sync.');
} catch (error) {
  console.error(error.message);
  if (error.status === 429) console.error('Límite de llamadas; esperar Retry-After:', error.retryAfter || 'consultar Guesty');
  process.exitCode = 1;
}
