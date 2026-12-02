import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('legacy photo preload command is rejected before opening live data or accessing Meta',()=>{
 const result=spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/prepare-instagram-media.mjs',import.meta.url)),'--photos'],{encoding:'utf8',env:{}});
 assert.equal(result.status,2);assert.match(result.stderr,/Photo preloading is disabled/);assert.equal(result.stdout,'');
});
