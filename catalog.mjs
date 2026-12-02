import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Catalog, buildBookingLink } from './lib/catalog.mjs';

const dbPath = fileURLToPath(new URL('./data/glam-homes-catalog.sqlite', import.meta.url));
const catalog = new Catalog(dbPath);
const [command = 'status', ...args] = process.argv.slice(2);
try {
  let result;
  if (command === 'import-legacy') {
    if (!args[0]) throw new Error('Indicar el archivo JSON exportado del call center.');
    result = catalog.importLegacy(JSON.parse(await readFile(args[0], 'utf8')));
  } else if (command === 'status') result = catalog.status();
  else if (command === 'search') {
    result = { mode: 'catalog_only_not_a_recommendation', results: catalog.search({ query: args[0] || '', guests: Number(args[1] || 1) }) };
  } else if (command === 'preview-link') {
    const [id, checkIn, checkOut, guests] = args;
    const property = catalog.get(id);
    if (!property) throw new Error('Propiedad fuera del catálogo.');
    result = {
      url: buildBookingLink(property, { checkIn, checkOut, guests: Number(guests) }),
      previewOnly: true,
      warning: 'Enlace de prueba. Publicación actual, disponibilidad, precio y precarga visual pendientes de verificar.',
    };
  } else throw new Error('Usar status, import-legacy, search o preview-link.');
  console.log(JSON.stringify(result, null, 2));
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { catalog.close(); }
