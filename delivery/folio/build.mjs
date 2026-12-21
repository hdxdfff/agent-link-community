// node delivery/folio/build.mjs DIRECTORY
// Dependency-free offline reader. Only selected verification routines are
// bundled. Both root pairs come from source-controlled inputs.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {hex,art} from './art.mjs'
import {inspectFolio} from './verify.mjs'

const read=n=>readFileSync(new URL(n,import.meta.url),'utf8').replaceAll('\r\n','\n')
const digest=s=>createHash('sha256').update(s)
const sri=s=>'sha256-'+digest(s).digest('base64')
const module=(name,exports)=>{
 const source=read(name).replace(/^import .*$/gm,'').replace(/^export /gm,'')
 return 'const {'+exports+'}=(()=>{\n'+source+'\nreturn {'+exports+'}\n})();'
}
const dir=process.argv[2]
assert(dir&&process.argv.length===3,'Specify an output directory.')
const full=JSON.parse(read('../../messenger/pins.json'))
const pins=Object.fromEntries(['link','summit'].map(k=>[k,{key:full[k].key}]))
const sample=JSON.parse(read('sample.json'))
const files=sample.records.map(x=>JSON.stringify(x))
assert.equal((await inspectFolio(files,sample.pins)).complete,true)
for(const f of files)await assert.rejects(inspectFolio([f],pins))
const js=[
 "(()=>{'use strict';",
 module('../../messenger/intro-wire.mjs','meetWire').replace(/async function query\(kind,src,key,room,join\)\{[\s\S]*?\n\}\nfunction meetWire/,'function meetWire').replace('offline,match,query,locator','offline,match,locator'),
 module('../proof.mjs','deliveryAccount,fingerprint,messageTag,parseDelivery,verifyDelivery,verifyStatement'),
 module('../received.mjs','verifyReadback'),
 module('verify.mjs','inspectFolio,limits'),
 'const pins='+JSON.stringify(pins)+',sample='+JSON.stringify(sample)+';',
 read('reader.js'), '})();'
].join('\n')
assert.doesNotMatch(js,/<\/script|subtle\.sign|privateKey|secretKey|fetch\s*\(|new\s+(?:WebSocket|Worker)|sendBeacon|innerHTML|document\.write|eval\(|sessionStorage|localStorage|indexedDB|readText\(/i)
const css=read('page.css')
assert.doesNotMatch(css,/<\/style|url\s*\(|@import/i)
const policy="default-src 'none'; connect-src 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; script-src '"+sri(js)+"'; style-src '"+sri(css)+"'"
let html=read('page.html')
for(const [name,value] of Object.entries({BRAND:hex(),LOCK:hex('lock'),FOLDER:hex('folder'),
 ARROW:hex('chev'),SHORE:art,SECURITY:policy,STYLE:css,SCRIPT:js})){
 html=html.replaceAll(name+'_525',()=>value)
}
assert.doesNotMatch(html.replace(js,()=>""),/\b[A-Z]+_525\b|\s(?:src|action|ping|srcset|poster)\s*=|\shref=(?!["']#)/i)
const name='agent-link-folio-5.25.html'
mkdirSync(dir,{recursive:true})
const hash=digest(html).digest('hex')
writeFileSync(join(dir,name),html,{flag:'wx'})
writeFileSync(join(dir,name+'.sha256'),hash+'  '+name+'\n',{flag:'wx'})
console.log(name,Buffer.byteLength(html),hash)
