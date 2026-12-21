import assert from 'node:assert/strict'
import test from 'node:test'
import app from './worker.mjs'
import pins from './pins.json' with {type:'json'}

function env(){
 const calls=[]
 let next=()=>new Response('page')
 return {calls,change:f=>{next=f},SELF:'summit',SUMMIT_WEB:{fetch(req){calls.push(req);return next(req)}}}
}
const request=(path,options={},origin=pins.summit.url)=>new Request(origin+path,options)
test('Summit homepage and exact verified script files are isolated from relay state',async()=>{
 const e=env()
 for(const [path,file,type] of [['/join','join.html','text/html'],['/summit/vault.mjs','vault.mjs','text/javascript'],
  ['/summit/nacl.js','nacl.js','text/javascript'],['/summit/summit.css','summit.css','text/css']]){
  const r=await app.fetch(request(path,{headers:{Cookie:'a=x',Referer:'https://example.org/',Authorization:'x'}}),e)
  assert.equal(r.status,200)
  assert.equal(await r.text(),'page')
  const q=e.calls.at(-1)
  assert.equal(q.url,pins.summit.url+'/'+file)
  assert.equal(q.redirect,'manual')
  assert.deepEqual([...q.headers],[])
  assert.equal(r.headers.get('content-type'),type+'; charset=utf-8')
  assert.equal(r.headers.get('cache-control'),'no-store')
  assert.equal(r.headers.get('referrer-policy'),'no-referrer')
  assert.equal(r.headers.get('access-control-allow-origin'),null)
  const csp=r.headers.get('content-security-policy')
  assert(csp.includes("default-src 'none'")&&csp.includes("frame-ancestors 'none'")&&!csp.includes('unsafe-'))
  assert.equal(r.headers.get('cross-origin-resource-policy'),'same-origin')
 }
 const r=await app.fetch(request('/join',{method:'HEAD'}),e)
 assert.equal(r.status,200)
 assert.equal(await r.text(),'')
})
test('no other home, method, query parameters or private files at the browser route',async()=>{
 const e=env()
 for(const f of ['/join?invite=x','/join?','/summit/index.html','/summit/card.mjs?x=1',
     '/summit/%2Eenv','/summit/vault.mjs.map','/summit/other.mjs']){
  assert.equal((await app.fetch(request(f),e)).status,404)
 }
 for(const method of ['POST','PUT','OPTIONS']){
  assert.equal((await app.fetch(request('/join',{method}),e)).status,405)
 }
 for(const u of [pins.link.url,'https://example.org']){
  assert.equal((await app.fetch(request('/join',{},u),e)).status,404)
 }
 for(const SELF of ['link','other',undefined]){
  assert.equal((await app.fetch(request('/join'),{...e,SELF})).status,404)
 }
 assert.equal((await app.fetch(request('/join'),{SELF:'summit'})).status,404)
 assert.equal(e.calls.length,0)
})
test('asset binding errors never become an application page',async()=>{
 const e=env()
 for(const f of [()=>Response.redirect('https://example.org'),()=>{throw Error()},()=>new Response('err',{status:404})]){
  e.change(f)
  const r=await app.fetch(request('/join'),e)
  assert.equal(r.status,503)
  assert.equal(await r.text(),'')
 }
})
