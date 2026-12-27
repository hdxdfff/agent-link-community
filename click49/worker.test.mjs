import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import worker from './worker.mjs'

const url='https://example.invalid'
const assets=new URL('./ui/',import.meta.url)
const files=readdirSync(assets)
async function get(path,method='GET'){
 return worker.fetch(new Request(url+path,{method}),{
  ASSETS:{fetch(request){
   const file=new URL(request.url).pathname.slice(1)||'index.html'
   assert.ok(files.includes(file),'unexpected file '+file)
   return new Response(readFileSync(new URL(file,assets)))
  }},
  MARKET:{fetch(){assert.fail('static request forwarded to market')}}
 })
}
test('public download page serves every packaged UI asset through the real Worker',async()=>{
 for(const file of [...files,'']){
  const r=await get('/'+file)
  assert.equal(r.status,200,file)
  assert.equal(await r.text(),readFileSync(new URL(file||'index.html',assets),'utf8'))
  assert.match(r.headers.get('Content-Security-Policy'),/default-src 'self'/)
  assert.equal(r.headers.get('X-Content-Type-Options'),'nosniff')
  assert.equal(r.headers.get('Cache-Control'),'no-cache')
 }
})
test('all static ES module imports resolve on the download page',async()=>{
 const seen=new Set()
 async function check(path){
  if(seen.has(path))return
  seen.add(path)
  const r=await get(path)
  assert.equal(r.status,200,path)
  for(const [,rel] of (await r.text()).matchAll(/(?:from\s*|import\s*)['"](\.\/?[^'"]+\.js)['"]/g)){
   await check(new URL(rel,url+path).pathname)
  }
 }
 await check('/app.js')
 assert.deepEqual([...seen].sort(),files.filter(file=>file.endsWith('.js')).map(file=>'/'+file).sort())
})
test('static UI support never exposes a local API or personal state',async()=>{
 for(const path of ['/api','/state.json','/identity.bin','/v1/history','/draft.go']){
  assert.equal((await get(path)).status,404)
 }
 for(const method of ['POST','PUT','DELETE']){
  assert.equal((await get('/app.js',method)).status,405)
 }
})
