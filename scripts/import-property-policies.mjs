import {readFile,writeFile,mkdir,rename,copyFile} from 'node:fs/promises';import {fileURLToPath} from 'node:url';import {dirname,resolve} from 'node:path';import {validatePolicies,POLICY_PATH} from '../lib/property-policies.mjs';import {DatabaseSync} from 'node:sqlite';
const input=process.argv[2];if(!input)throw Error('Usage: node scripts/import-property-policies.mjs approved.json [--validate]');
const data=validatePolicies(JSON.parse(await readFile(resolve(input),'utf8')));
const db=new DatabaseSync(fileURLToPath(new URL('../data/glam-homes-catalog.sqlite',import.meta.url)),{readOnly:true});
try{for(const e of data.entries)if(e.listingId!=='global'&&!db.prepare('SELECT 1 FROM properties WHERE listing_id=? AND public_at_snapshot=1').get(e.listingId))throw Error('Policy property is not in the public catalog');}finally{db.close();}
if(!process.argv.includes('--validate')){
 const target=fileURLToPath(POLICY_PATH);await mkdir(dirname(target),{recursive:true});
 try{await copyFile(target,target+'.backup-'+Date.now());}catch(e){if(e.code!=='ENOENT')throw e;}
 await writeFile(target+'.tmp',JSON.stringify(data,null,2),{mode:0o600});await rename(target+'.tmp',target);
}
console.log(JSON.stringify({validated:true,imported:!process.argv.includes('--validate'),approved:data.entries.filter(e=>e.approved).length,pending:data.entries.filter(e=>!e.approved).length}));
