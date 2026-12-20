// Release helper. End users need Node.js only. Supply an existing esbuild 0.28.2 binary.
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {verifyPublic} from './protocol.mjs'

const [builder,destination]=process.argv.slice(2)
assert(builder&&destination&&process.argv.length===4,'Usage: node quick/bundle.mjs PATH_TO_ESBUILD NEW_FILE.mjs')
const exe=resolve(builder)
const here=fileURLToPath(new URL('./',import.meta.url))
assert.equal(execFileSync(exe,['--version'],{encoding:'utf8'}).trim(),'0.28.2')
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const pins=JSON.parse(read('../messenger/pins.json'))
const sample=JSON.parse(read('./sample.json'))
assert.equal(verifyPublic(sample,pins).closures,2)
let source=read('cli.mjs')
const change=(a,b)=>{
 assert.equal(source.split(a).length,2)
 source=source.replace(a,()=>b)
}
change("const profile=JSON.parse(readFileSync(new URL('../messenger/pins.json',import.meta.url)))",
 'const profile='+JSON.stringify(pins))
change("  const f=mode==='sample'?fileURLToPath(new URL('./sample.json',import.meta.url)):path\n  return say(verifyPublic(readJson(f,120000),profile))",
 "  return say(verifyPublic(mode==='sample'?"+JSON.stringify(sample)+":readJson(path,120000),profile))")
source=source.replaceAll('quick/cli.mjs','agent-link-4.8.mjs')
const bytes=execFileSync(exe,['--bundle','--platform=node','--format=esm','--target=node22.13','--legal-comments=inline',
 '--banner:js=// Agent Link 4.8 · https://github.com/hdxdfff/agent-link-community · Includes TweetNaCl.js (public domain)\nimport {createRequire as agentLinkRequire} from "node:module";const require=agentLinkRequire(import.meta.url);',
 '--sourcefile=cli.mjs'],{cwd:here,input:source,maxBuffer:1000000})
assert.doesNotMatch(bytes.toString(),/-----BEGIN [A-Z ]*PRIVATE KEY-----|"(?:secret|signing|box)"\s*:\s*"[\w-]{35,}"|\/home\/|[A-Z]:\\Users\\/i)
writeFileSync(resolve(destination),bytes,{mode:0o644,flag:'wx'})
console.log('Verified public sample. Standalone build',bytes.length,createHash('sha256').update(bytes).digest('hex'))
