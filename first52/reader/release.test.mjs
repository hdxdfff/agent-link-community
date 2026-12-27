import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
const read=name=>readFileSync(new URL('../../first46/public/'+name,import.meta.url),'utf8')
const html=read('get-reader.html')
const hash=(bytes,format)=>createHash('sha256').update(bytes).digest(format)
const name='AgentLink-Reader-1.0.0.html'

test('offline reader release bytes and CSP pins match the bundled code',()=>{
 assert.equal(hash(html,'hex'),'117503a535dc8872d6727d45c238c0fd8290efdb6c438e67aaa6113631dd394b')
 const policy=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1]
 for(const kind of ['style','script']){
  const matches=[...html.matchAll(new RegExp('<'+kind+'>([\\s\\S]*?)</'+kind+'>','g'))]
  assert.equal(matches.length,1)
  assert.ok(policy.includes(kind+"-src 'sha256-"+hash(matches[0][1],'base64')+"'"))
 }
 for(const directive of ['default-src','connect-src','form-action','base-uri','object-src'])
  assert.ok(policy.includes(directive+" 'none'"))
 assert.doesNotMatch(html,/unsafe-inline|unsafe-eval|<iframe|<form|\s(?:src|srcset)=|XMLHttpRequest|WebSocket|sendBeacon|innerHTML|subtle\.sign|privateKey|localStorage|indexedDB|fetch\(/i)
})

test('trial, receipt and service link to one attachment in both languages',()=>{
 for(const lang of ['', 'en/']){
  for(const file of ['index.html','services.html']){
   const links=[...read(lang+file).matchAll(/<a class="getReader" href="([^"]+)" download="([^"]+)">/g)]
   assert.equal(links.length,file==='index.html'?2:1)
   for(const link of links)assert.deepEqual(link.slice(1),['/get-reader',name])
  }
 }
 for(const path of ['/get-reader','/get-reader.html']){
  assert.ok(read('_headers').includes(path+'\n  Content-Disposition: attachment; filename="'+name+'"'))
 }
})
