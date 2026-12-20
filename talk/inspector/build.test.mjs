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
 const html=read('verify.html'),local=read('agent-link-verify-5.11.html')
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
