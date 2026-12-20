// Reproducible operator tool. No package registry or installer runs on the user's device.
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {hash} from '../mesh/wire.mjs'

const [builder,out]=process.argv.slice(2)
assert(builder&&out&&process.argv.length===4,'Usage: node observation/bundle.mjs PATH_TO_ESBUILD NEW_FILE.mjs')
const exe=resolve(builder)
assert.equal(execFileSync(exe,['--version'],{encoding:'utf8'}).trim(),'0.28.2')
const dir=fileURLToPath(new URL('../observation/',import.meta.url))
const pins=JSON.parse(readFileSync(new URL('../messenger/pins.json',import.meta.url)))
const sample=JSON.parse(readFileSync(new URL('./sample/read.json',import.meta.url)))
assert.deepEqual(Object.keys(pins).sort(),['link','summit'])
const source=readFileSync(new URL('../observation/cli.mjs',import.meta.url),'utf8').replaceAll('node observation/cli.mjs','node agent-receipt-5.7.mjs')
const buf=execFileSync(exe,['--bundle','--platform=node','--format=esm','--target=node22.13','--minify-syntax',
 '--define:AGENTLINK_PINNED='+JSON.stringify(JSON.stringify(pins)),
 '--define:AGENTLINK_SAMPLE='+JSON.stringify(JSON.stringify(sample)),
 '--banner:js=// Agent Link Receipt 5.7 | includes TweetNaCl.js (public domain)\nimport {createRequire as agentLinkRequire} from "node:module";const require=agentLinkRequire(import.meta.url);',
 '--sourcefile=cli.mjs'],{cwd:dir,input:source,maxBuffer:1500000})
assert.doesNotMatch(buf.toString(),/-----BEGIN [A-Z ]*PRIVATE KEY-----|"(?:secret|signing|box)"\s*:\s*"[\w-]{35,}"|\/home\/|[A-Z]:\\Users\\/i)
writeFileSync(resolve(out),buf,{flag:'wx',mode:0o644})
console.log('Standalone bytes',buf.length,'SHA-256',hash(buf))
