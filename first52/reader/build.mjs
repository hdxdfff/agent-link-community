// Usage: node build.mjs EMPTY_DIRECTORY. Only these local inputs are bundled.
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join,resolve,relative} from 'node:path'
import {strict as assert} from 'node:assert'
import {fileURLToPath} from 'node:url'
import {logo,lock,file,tip,icon,tickets} from './paper.mjs'
import {inspectBytes} from './core.mjs'
import pins from '../../federation/pins.json' with {type:'json'}

export const basename='AgentLink-Reader-1.0.0.html'
const dir=fileURLToPath(new URL('./',import.meta.url))
const hash=(text,format='hex')=>createHash('sha256').update(text).digest(format)
const word=(id,tag='span')=>`<${tag} data-word="${id}"></${tag}>`
const markup=`<p id="fallback">Download the official HTML file and open it locally in a browser with JavaScript enabled. 请下载官方 HTML 文件，用启用了 JavaScript 的浏览器在本机打开。</p>
<div id="stage"><div id="page" hidden>
<header><div class="brand">${logo}Agent Link</div><nav><span class="local">${lock}${word('privacy')}</span><button id="lang"></button></nav></header>
<main>
 <section id="home">
  <div>
   <div class="eyebrow" data-word="local"></div>
   <h1>${word('h1a')}<br>${word('h1b')}${word('mark','em')}</h1>
   <p class="lead" data-word="why"></p>
   <div class="actions">
    <button class="primary" id="pick">${file}${word('pick')}</button>
    <button class="demo" id="demo">${word('demo')}${tip}</button>
   </div>
  </div>
  <button id="pictures">${tickets}</button>
 </section>
 <input id="files" type="file" multiple hidden accept=".json,application/json">
 <section id="result" hidden aria-labelledby="status">
  <div class="eyebrow" id="tag"></div>
  <h2 tabindex="-1" id="status" aria-describedby="description tag"></h2>
  <p id="description" role="status"></p>
  <div id="trail"></div>
  <div class="actions">
   <button class="primary" id="next"></button><button class="reset" id="back"></button>
   <button id="clear"></button>
  </div>
  <p id="bounds"></p>
 </section>
</main>
<footer>${word('sizeLimit')}<button id="about">${word('about')}${icon('M5 12h14M12 5v14',17)}</button></footer>
<dialog id="help" aria-labelledby="helpTitle">
 <h2 id="helpTitle" data-word="about"></h2>
 ${word('which','h3')}${word('files','p')}
 ${word('chain','h3')}${word('explanation','p')}
 ${word('limits','h3')}${word('trust','p')}
 <button id="close" data-word="close"></button>
</dialog>
<div id="drop" hidden data-word="drop"></div>
</div></div>`

export async function bundle(){
 const esbuild=createRequire(import.meta.url)('esbuild')
 assert.equal(esbuild.version,'0.28.2')
 const {east,west,link}=pins
 const sample=await inspectBytes(readFileSync(join(dir,'../example.json')))
 assert.equal(sample.signatures,10)
 const options={
  absWorkingDir:dir,entryPoints:['reader.mjs'],bundle:true,write:false,format:'iife',
  platform:'browser',charset:'utf8',legalComments:'none',target:'es2022',
  minifyWhitespace:true,metafile:true,define:{__SAMPLE_CHAIN__:JSON.stringify(sample.chain)},
  plugins:[{name:'public-verification-keys',setup(b){
   b.onLoad({filter:/[\\/]federation[\\/]pins\.json$/},()=>({loader:'json',contents:JSON.stringify({
    east:{relay:east.relay},west:{node:west.node,relay:west.relay},link
   })}))
  }}]
 }
 const result=await esbuild.build(options)
 const sources=Object.keys(result.metafile.inputs).map(f=>relative(dir,resolve(dir,f)).replaceAll('\\','/')).sort()
 assert.deepEqual(sources,['../example.json','../../federation/pins.json','../../first46/public/issuer.mjs',
  '../../first46/public/tools.mjs','core.mjs','reader.mjs','words.mjs'].sort())
 const js=result.outputFiles[0].text.trim()
 const css=readFileSync(join(dir,'reader.css'),'utf8').replaceAll('\r\n','\n').trim()
 assert.doesNotMatch(css,/url\(|@import|<\/style/i)
 assert.doesNotMatch(js,/https?:|fetch\(|XMLHttpRequest|WebSocket|EventSource|import\(|postMessage|sendBeacon|indexedDB|localStorage|sessionStorage|document\.cookie|innerHTML|privateKey|subtle\.sign|<\/script/i)
 const csp=`default-src 'none'; script-src 'sha256-${hash(js,'base64')}'; style-src 'sha256-${hash(css,'base64')}'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; img-src data:`
 return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="data:,"><title>Agent Link · Offline receipt check</title>
<style>${css}</style></head><body>
${markup}
<script>${js}</script>
</body></html>\n`
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 assert.equal(process.argv.length,3,'Specify an empty output directory')
 const out=resolve(process.argv[2]),html=await bundle()
 mkdirSync(out,{recursive:true})
 const sums=hash(html)+'  '+basename+'\n'
 writeFileSync(join(out,basename),html,{flag:'wx'})
 writeFileSync(join(out,'SHA256SUMS'),sums,{flag:'wx'})
 process.stdout.write(sums)
}
