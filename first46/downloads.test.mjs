import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import worker from './worker.mjs'

const prefix='https://first.invalid/sdk/'
const file='AgentLink-Developer-Kit-1.7.0.zip'
const payload=Buffer.from('0123456789')
const current='"sample-1"'
async function request(range,overrides={}){
 const {name=file,method='GET',headers={},data=payload,status=200,asset={},read}=overrides
 const input=new Request(prefix+name,{method,headers:{...headers,...(range?{Range:range}:{})}})
 let hits=0
 const env={ASSETS:{async fetch(req){
  hits++
  assert.equal(req.method,method)
  assert.equal(req.url,input.url)
  if(read)read(req)
  const response=new Response(method==='HEAD'||status===304?null:data,{status,headers:{
   'content-type':'application/zip',etag:current,'content-length':String(data.length),
   'content-disposition':'attachment; filename="'+file+'"','referrer-policy':'no-referrer',
   'x-content-type-options':'nosniff','cache-control':'no-cache',...asset}})
  if(overrides.unsized)response.headers.delete('content-length')
  return response
 }}}
 const r=await worker.fetch(input,env,{})
 const bytes=Buffer.from(await r.arrayBuffer())
 assert.equal(hits,1)
 return {status:r.status,h:r.headers,bytes}
}
test('a supported ZIP advertises ranges without changing ordinary GET or HEAD',async()=>{
 for(const method of ['GET','HEAD']){
  const {status,h,bytes}=await request(null,{method})
  assert.equal(status,200)
  assert.equal(h.get('accept-ranges'),'bytes')
  assert.equal(h.get('cache-control'),'no-cache')
  assert.equal(h.get('content-range'),null)
  assert.deepEqual(bytes,method==='GET'?payload:Buffer.alloc(0))
 }
})
test('open, closed, clipped, case-insensitive and suffix requests keep the original identity',async()=>{
 for(const [range,start,end] of [['bytes=0-0',0,0],['bytes=3-',3,9],['bytes=6-987',6,9],['bytes=-4',6,9],['Bytes=002-003',2,3],['bytes=-12',0,9],['bytes=9-9',9,9],['bytes=0-999999999999999999999999',0,9]]){
  const {status,h,bytes}=await request(range,{headers:{'If-Range':current,'If-None-Match':'"old"'},read:req=>{
   assert.ok(!req.headers.has('range')&&!req.headers.has('if-range'))
   assert.equal(req.headers.get('if-none-match'),'"old"')
  }})
  assert.equal(status,206,range)
  assert.equal(h.get('etag'),current)
  assert.equal(h.get('accept-ranges'),'bytes')
  assert.equal(h.get('content-range'),'bytes '+start+'-'+end+'/10')
  assert.equal(h.get('content-length'),String(end-start+1))
  assert.equal(h.get('cache-control'),'no-store')
  assert.equal(h.get('referrer-policy'),'no-referrer')
  assert.equal(h.get('x-content-type-options'),'nosniff')
  assert.equal(h.get('content-disposition'),'attachment; filename="'+file+'"')
  assert.deepEqual(bytes,payload.subarray(start,end+1))
 }
})
test('a missing or mismatched strong validator forces a fresh full response',async()=>{
 for(const [given,actual] of [['"old"',current],['W/'+current,current],[current,'W/'+current],['""',''],['Mon, 28 Dec 2026 12:00:00 GMT',current]]){
  const {status,h,bytes}=await request('bytes=1-',{headers:{'If-Range':given},asset:{etag:actual}})
  assert.equal(status,200)
  assert.equal(h.get('content-range'),null)
  assert.deepEqual(bytes,payload)
 }
})
test('unsatisfiable offsets and zero-length suffixes return only the complete size',async()=>{
 for(const range of ['bytes=10-','bytes=11-25','bytes=999999999999999999999999-','bytes=-0']){
  const {status,h,bytes}=await request(range)
  assert.equal(status,416)
  assert.equal(h.get('content-range'),'bytes */10')
  assert.equal(h.get('cache-control'),'no-store')
  assert.equal(h.get('content-disposition'),null)
  assert.equal(bytes.length,0)
 }
})
test('ignore malformed and multi-range requests, never concatenate partial results',async()=>{
 for(const range of ['bytes=','foo=1-2','bytes=2-1','bytes=1-2,4-5','bytes=-','bytes=4.2-6','bytes=+1-4','bytes='+'9'.repeat(2048)+'-']){
  const {status,bytes}=await request(range)
  assert.equal(status,200)
  assert.deepEqual(bytes,payload)
 }
})
test('leave non-archive resources, HEAD ranges, cache hits and errors alone',async()=>{
 for(const name of ['catalog.json','Other.zip','AgentLink-Beta.zip','Developer-1.7-SHA256SUMS.txt','nested/'+file]){
  const {status,h,bytes}=await request('bytes=0-1',{name})
  assert.equal(status,200)
  assert.equal(h.get('accept-ranges'),null)
  assert.deepEqual(bytes,payload)
 }
 assert.equal((await request('bytes=0-1',{method:'HEAD'})).status,200)
 for(const status of [304,404,412,503]){
  const r=await request('bytes=0-1',{status})
  assert.equal(r.status,status)
  assert.equal(r.h.get('accept-ranges'),null)
 }
 for(const asset of [{'content-type':'text/html'},{'content-encoding':'gzip'}]){
  const r=await request('bytes=0-1',{asset})
  assert.equal(r.status,200)
  assert.equal(r.h.get('accept-ranges'),null)
  assert.deepEqual(r.bytes,payload)
 }
})
test('every released SDK ZIP can resume at a non-block boundary without losing a byte',async()=>{
 const dir=new URL('./public/sdk/',import.meta.url)
 const names=readdirSync(dir).filter(n=>n.endsWith('.zip'))
 assert.ok(names.length>=25)
 for(const name of names){
  const data=readFileSync(new URL(name,dir))
  const stop=Math.floor(data.length*.41)
  const a=await request('bytes=0-'+(stop-1),{name,data})
  const b=await request('bytes='+stop+'-',{name,data,headers:{'If-Range':a.h.get('etag')}})
  assert.equal(a.status,206,name)
  assert.equal(b.status,206,name)
  assert.ok(Buffer.concat([a.bytes,b.bytes]).equals(data))
  const h=createHash('sha256').update(a.bytes).update(b.bytes).digest('hex')
  const sums=readdirSync(dir).filter(n=>n.endsWith('.txt')).map(p=>readFileSync(new URL(p,dir),'utf8')).join('\n')
  assert.ok(sums.includes(h+'  '+name),name)
 }
})

test('untrusted lengths cannot produce a misleading successful partial response',async()=>{
 const small=await request('bytes=3-4',{unsized:true})
 assert.equal(small.status,206)
 assert.equal(small.bytes.toString(),'34')
 for(const r of [await request('bytes=0-1',{asset:{'content-length':'12'}}),
                 await request('bytes=0-1',{data:Buffer.alloc(2097153),unsized:true})]){
  assert.equal(r.status,502)
  assert.equal(r.h.get('content-range'),null)
  assert.equal(r.bytes.length,0)
 }
})

test('an old digest for the whole ZIP is never presented as the digest for a piece',async()=>{
 const part=await request('bytes=0-2',{asset:{'content-md5':'whole','content-digest':'whole','repr-digest':'whole'}})
 assert.equal(part.h.get('content-md5'),null)
 assert.equal(part.h.get('content-digest'),null)
 assert.equal(part.h.get('repr-digest'),'whole')
})
