import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Script} from 'node:vm'

const sri=text=>'sha256-'+createHash('sha256').update(text).digest('base64')

test('the offline file and website share exact code, CSS, trusted pins and public example',t=>{
 const out=mkdtempSync(join(tmpdir(),'conversation-inspector-'))
 t.after(()=>rmSync(out,{recursive:true,force:true}))
 execFileSync(process.execPath,[fileURLToPath(new URL('build.mjs',import.meta.url)),out])
 const read=name=>readFileSync(join(out,name),'utf8')
 const html=read('verify.html'),local=read('agent-link-verify-5.17.html')
 const js=read('verify.js'),css=read('verify.css')
 new Script(js)
 for(const page of [html,local]){
  assert.match(page,/default-src 'none'; connect-src 'none'; form-action 'none'/)
  for(const asset of [js,css])assert(page.includes(sri(asset)))
 }
 assert.equal(local.match(/<script>([\s\S]*?)<\/script>/)?.[1],js)
 assert.equal(local.match(/<style>([\s\S]*?)<\/style>/)?.[1],css)
 assert.doesNotMatch(local,/<(?:script|img|iframe|link|a) [^>]*(?:src|href)=|unsafe-inline|unsafe-eval/i)
 assert.doesNotMatch(js,/\b(?:fetch|WebSocket|localStorage|sessionStorage|indexedDB|innerHTML)\b/)
 for(const file of ['../../messenger/pins.json','../sample.json']){
  const s=readFileSync(new URL(file,import.meta.url),'utf8').trim()
  assert(js.includes(file==='../sample.json'?JSON.stringify(s):JSON.stringify(JSON.parse(s))))
 }
})

test('a verified requester archive can open on its own, even before the last turn',async()=>{
 const el=()=>({
  append(...items){this.children.push(...items)},children:[],
  replaceChildren(...items){this.children=items},
  classList:{toggle(){},remove(){}},addEventListener(){},focus(){}
 })
 const elements=new Map(),getElementById=id=>{
  if(!elements.has(id))elements.set(id,el())
  return elements.get(id)
 }
 const document={getElementById,createElement:el,addEventListener(){}}
 const window={scrollTo(){},addEventListener(){}}
 const js=readFileSync(new URL('view.js',import.meta.url),'utf8')
 for(const checked of [1,2,3]){
  const reviews=Array.from({length:checked},()=>({checkedAt:1733000000}))
  const inspectConversation=async()=>({kind:'requester',approved:3,checked,reviews,
    signatures:4*checked,requester:'ask',owner:'serve',session:'one'})
  const open=new Script(js+'\nprocessFiles').runInNewContext({
   window,document,pins:{},EvidenceError:Error,inspectConversation
  })
  await open([{size:1,arrayBuffer:async()=>new ArrayBuffer(1)}])
  const result=getElementById('result')
  assert.equal(result.hidden,false)
  assert.equal(result.children[1].textContent,checked===3?'提问方凭证已收齐':'提问方凭证有效')
  assert.equal(result.children[2].children[0].textContent,'前 '+checked+' / 3 轮已核对')
  assert.equal(result.children.at(-1).children[0].textContent,'加入会话凭证')
 }
})
