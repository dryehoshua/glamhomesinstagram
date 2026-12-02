// Same deterministic tools used by the API agent and the temporary manual Instagram bridge.
import { Catalog } from './lib/catalog.mjs';
import { fileURLToPath } from 'node:url';
import { GuestyClient } from './lib/guesty.mjs';
import { ConciergeTools } from './lib/concierge-tools.mjs';
const catalog=new Catalog(fileURLToPath(new URL('./data/glam-homes-catalog.sqlite',import.meta.url)));
try {
  const tools=new ConciergeTools({catalog,guesty:new GuestyClient()});
  console.log(JSON.stringify(await tools.execute(process.argv[2]||'catalog_summary',JSON.parse(process.argv[3]||'{}')),null,2));
} catch(error) { console.error(error.message); process.exitCode=1; }
finally {catalog.close();}
