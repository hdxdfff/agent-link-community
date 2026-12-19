import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {Relay} from './worker.mjs'
import {identity,client,verifyStatus} from './sdk.mjs'
import {now,stamp,id,types} from './wire.mjs'
import {aggregate} from './stats.mjs'
const names=['arc','bay','cove']
function storage(){
 const db=new DatabaseSync(':memory:')
 let alarm=null
 return {sql:{exec:(s,...a)=>({toArray:()=>db.prepare(s).all(...a)})},setAlarm:async n=>{alarm=n},getAlarm:async()=>alarm}
}
function mesh(){
 const r={},profile={},keys=names.map(n=>identity(n))
 for(const n of names){
  const env={SELF:n,PEERS:{}}
  r[n]=new Relay({storage:storage()},env)
  profile[n]={url:'https://'+n+'.example.org',key:r[n].key.key}
 }
 for(const n of names)for(const k of names.filter(x=>x!==n)){
  r[n].peers[k]={...profile[k],binding:k}
  r[n].env[k]={fetch:(url,o)=>r[k].fetch(new Request(url,o))}
 }
 const c=keys.map(k=>client(k,(url,o)=>r[new URL(url).hostname.split('.')[0]].fetch(new Request(url,o)),profile))
 return {r,profile,keys,c}
}
async function pair(x,y){
 await x.allow(y.address,types)
 await y.allow(x.address,types)
}
async function transfer(x,y,type='json',value={word:'地图'},parent=''){
 const q=x.prepare(y.address,type,value,parent)
 const result=await x.submit(q)
 assert.equal(result.data.state,'delivered')
 const m=(await y.inbox(x.address)).find(m=>m.id===q.p.id)
 assert.deepEqual(m.value,value)
 await y.read(x.address,m.id)
 return x.status(y.address,m.id)
}
test('six directions across three isolated stores, sender signatures and read claims',async()=>{
 const {c,profile,r}=mesh()
 for(const x of c)for(const y of c)if(x!==y)await x.allow(y.address,types)
 for(const x of c)for(const y of c)if(x!==y){
  const evidence=await transfer(x,y)
  assert.equal(verifyStatus(evidence,profile).state,'read')
  const bad=structuredClone(evidence);bad.receipt.p.body='{}'
  assert.throws(()=>verifyStatus(bad,profile))
 }
 const snaps=Object.fromEntries(names.map(k=>[k,r[k].metrics()]))
 const a=aggregate(snaps,profile)
 assert.equal(a.total,6);assert.equal(a.read,6);assert.equal(a.lab,0)
 snaps.arc.p.at-=300;const partial=aggregate(snaps,profile)
 assert.deepEqual(partial.missing,['arc']);assert.equal(partial.total,4)
})
test('two real grants, typed allow list, tamper and replay checks',async()=>{
 const {c:[a,b],r}=mesh()
 await a.allow(b.address)
 const q=a.prepare(b.address,'text','confidential-marker')
 await assert.rejects(a.submit(q),{status:403})
 await b.allow(a.address)
 await assert.rejects(a.submit(a.prepare(b.address,'request',{})),{status:403})
 const fake=structuredClone(q);fake.p.type='json'
 await assert.rejects(a.submit(fake))
 assert.ok(!JSON.stringify(q).includes('confidential-marker'))
 await Promise.all([a.submit(q),a.submit(q)])
 assert.equal((await b.inbox(a.address)).length,1)
 assert.ok(!r.arc.one('SELECT packet FROM mail').packet.includes('confidential-marker'))
 assert.equal(JSON.parse(r.arc.metrics().p.body).total,1)
})
test('withdrawal and re-grant at either end never restore queued content',async()=>{
 for(const side of [0,1]){
  const {c:[a,b]}=mesh();await pair(a,b)
  const q=a.prepare(b.address,'text','withdrawn');await a.submit(q)
  const x=side?a:b,y=side?b:a
  await x.cut(y.address);await x.allow(y.address,types)
  assert.equal((await b.inbox(a.address)).length,0)
  await assert.rejects(b.read(a.address,q.p.id))
  await transfer(a,b)
 }
})
test('request response belongs to one read request and has a unique result',async()=>{
 const {c:[a,b,c]}=mesh();await pair(a,b);await pair(b,c)
 const q=a.prepare(b.address,'request',{task:'sum'})
 await a.submit(q)
 const result=b.prepare(a.address,'result',{sum:10},q.p.id)
 await assert.rejects(b.submit(result))
 await b.read(a.address,q.p.id)
 await assert.rejects(c.submit(c.prepare(b.address,'result',{},q.p.id)))
 await transfer(b,a,'result',{sum:10},q.p.id)
 await assert.rejects(b.submit(result))
})
test('cancel blocks read after remote delivery',async()=>{
 const {c:[a,b]}=mesh();await pair(a,b)
 const q=a.prepare(b.address,'text','x')
 await a.submit(q);await a.cancel(b.address,q.p.id)
 assert.deepEqual(await b.inbox(a.address),[])
 await assert.rejects(b.read(a.address,q.p.id))
})
test('restart after delivery timeout reuses ID and respects expiry',async()=>{
 const {c:[a,b],r}=mesh();await pair(a,b)
 const hop=r.arc.env.bay.fetch
 r.arc.env.bay.fetch=async(url,o)=>{
  const response=await hop(url,o)
  if(JSON.parse(o.body).q.p.op==='put')throw Error('lost reply')
  return response
 }
 const q=a.prepare(b.address,'text','once')
 assert.equal((await a.submit(q)).data.state,'queued')
 r.arc.env.bay.fetch=hop
 r.arc=new Relay({storage:r.arc.s},r.arc.env)
 r.arc.db('UPDATE mail SET due=0')
 await r.arc.alarm()
 assert.equal((await a.status(b.address,q.p.id)).data.state,'delivered')
 assert.equal((await b.inbox(a.address)).length,1)
 r.arc.db('UPDATE grants SET until=?',now()-5)
 assert.deepEqual(await b.inbox(a.address),[])
})
test('remote metadata, signature and clock cannot be substituted',async()=>{
 const {c:[a,b],keys,r}=mesh();await pair(a,b)
 const q=a.prepare(b.address,'text','abc')
 await assert.rejects(a.submit(stamp(keys[0].signing,'send',{...q.p,at:now()-601})),{status:408})
 const tag=stamp(keys[0].signing,'hop',{op:'put',from:'arc',to:'bay',nonce:id(),at:now(),claim:'',tag:id(),version:1})
 assert.throws(()=>r.bay.hop({q:tag,msg:q}))
 assert.throws(()=>a.prepare(b.address,'text','a'.repeat(4500)))
})
test('a relay cannot sign a fabricated recipient read',async()=>{
 const {c:[a,b],r}=mesh();await pair(a,b)
 const q=a.prepare(b.address,'text','check');await a.submit(q)
 await assert.rejects(r.bay.cross('arc','ack',q,1,JSON.stringify(q)))
 assert.equal((await a.status(b.address,q.p.id)).data.state,'delivered')
})
test('symmetric policy revision, stale updates and wrong home',async()=>{
 const {c:[a,b],keys}=mesh();await pair(a,b)
 const q=stamp(keys[0].signing,'cut',{src:a.address,dst:b.address,id:id(),at:now(),rev:0})
 await assert.rejects(a.submit(q),{status:409})
 await assert.rejects(a.allow(identity('arc').address))
})
import {answerSum} from './deepseek.mjs'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
test('DeepSeek restricted integration mock checks results, limits disclosure and avoids instruction forwarding',async()=>{
 const {c:[a,b]}=mesh();await pair(a,b)
 const q=a.prepare(b.address,'request',{task:'sum',numbers:[9,1],instructions:'irrelevant marker'})
 await a.submit(q)
 const options={model:'test',key:'mock',transport:async(url,opts)=>{
  assert.equal(new URL(url).hostname,'api.deepseek.com')
  assert.ok(!opts.body.includes('marker'))
  return Response.json({choices:[{message:{content:'10'}}]})
 }}
 await answerSum(b,a.address,q.p.id,options)
 assert.deepEqual((await a.inbox(b.address))[0].value,{sum:10})
 await assert.rejects(answerSum(b,a.address,q.p.id,options))
 const f=a.prepare(b.address,'request',{task:'sum',numbers:[88,88]})
 await a.submit(f)
 await assert.rejects(answerSum(b,a.address,f.p.id,options),{status:422})
})
test('MCP honors its exact request boundary and does not expose administrative operations',()=>{
 const dir=mkdtempSync(join(tmpdir(),'al38-fixture-'))
 const user=identity('arc'),peer=identity('bay').address,target=id()
 writeFileSync(join(dir,'key'),JSON.stringify(user),{mode:0o600})
 const env={...process.env,AL38_HOME:dir,AL38_PEER:peer,AL38_TOOLS:'inbox,read,reply,send,allow,cut',AL38_REQUEST:target}
 const run=(script,args,input='')=>{
  const p=spawnSync(process.execPath,[fileURLToPath(new URL('./'+script,import.meta.url)),...args],{env,input,encoding:'utf8'})
  assert.equal(p.status,0);assert.ok(!p.stdout.includes(user.signing.secret)&&!p.stdout.includes(user.box))
  return p.stdout.trim()
 }
 const input=[{id:1,method:'initialize'},{method:'notifications/initialized'},{id:2,method:'tools/list'},...['allow','cut','send','read','reply'].map((name,i)=>({id:i+3,method:'tools/call',params:{name,arguments:{id:id()}}}))].map(q=>JSON.stringify({...q,jsonrpc:'2.0'})).join('\n')+'\n'
 const data=run('mcp.mjs',[],input).split('\n').map(x=>JSON.parse(x))
 assert.deepEqual(data[1].result.tools.map(t=>t.name),['inbox','read','reply'])
 assert.ok(data.slice(2).every(x=>x.result.isError))
 for(const tool of ['claude','gemini','openclaw','codex']){
  const cfg=run('connect.mjs',[tool,peer])
  assert.ok(cfg.includes('AL38_PEER')&&cfg.includes('inbox')&&!cfg.includes('reply'))
  if(tool!=='codex')JSON.parse(cfg)
 }
})
