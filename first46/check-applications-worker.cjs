// An isolated Worker exercise. All subrequests go to the local fixture below.
const {Miniflare,Response:LocalResponse,convertV4MiniflareOptions}=require('miniflare')
const {buildSync}=require('esbuild')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const assert=require('node:assert/strict')

async function main(){
 const {check,keypair,stamp,ack,request,ref,id,hash,now}=await import('../federation/wire.mjs')
 async function view(url,path,issuer){
  const res=await fetch(new URL(path,url))
  assert.equal(res.status,200)
  const proof=check(JSON.parse(res.headers.get('x-agent-link-view')),issuer,'directory.view.1','at path digest')
  const body=await res.text()
  assert.equal(proof.path,path)
  assert.equal(proof.digest,hash(body))
  assert.ok(Math.abs(now()-proof.at)<=20)
  return JSON.parse(body)
 }
 const {projectMarker,verifyTrials}=await import('./activation.mjs')
 const {order,fingerprint,inspect}=await import('../ten47/protocol.mjs')
 const {prepare,title,root,directory}=await import('./directory.mjs')
 const {directoryBody,publication}=await import('./freshness.mjs')
 const {summarize,optionalListing}=await import('../first52/listing-receipt.mjs')
 const pins=(await import('../federation/pins.json',{with:{type:'json'}})).default
 const a=keypair(),b=keypair(),agent=keypair(),person=keypair()
 pins.east.relay=a.key
 pins.west.relay=b.key
 pins.west.node=agent.key
 const q=request(person,a.key,b.key,pins.link)
 const f=stamp(a,'route',{request:ref(q)})
 const r=stamp(agent,'answer',{route:ref(f),model:'none',challenge:id(),output:hash(q.p.input)})
 const w=stamp(b,'witness',{answer:ref(r)})
 const proof={q,f,r,w}
 proof.ack=ack(person,proof)
 proof.pass=stamp(a,'pass',{ack:ref(proof.ack)})
 proof.done=stamp(b,'complete',{pass:ref(proof.pass),at:now()})
 proof.receipt=stamp(a,'receipt',{complete:ref(proof.done)})
 const body=JSON.stringify(prepare(person,proof,'offline-test','research'))
 const issue={title,state:'open',locked:false,user:{login:'offline-test',id:1,type:'User'},
  body,number:301,created_at:new Date().toISOString(),html_url:root+'/issues/301',
  repository_url:'https://api.github.com/repos/hdxdfff/agent-link-community'}
 // Only the temporary in-memory bundle receives the test verification keys.
 const source=`import pins from '../federation/pins.json' with {type:'json'}
 import tests from './project-trials.json' with {type:'json'}
 tests.push(${JSON.stringify({marker:projectMarker(fingerprint(person.key)),until:(Math.floor(now()/86400)+1)*86400})})
 Object.assign(pins,${JSON.stringify(pins)})
 export {default,History} from './worker.mjs'`
 const script=buildSync({stdin:{contents:source,resolveDir:__dirname},platform:'node',bundle:true,
  target:'es2022',format:'esm',write:false}).outputFiles[0].text
 const config=JSON.parse(readFileSync(join(__dirname,'wrangler.jsonc'),'utf8'))
 let reads=0
 const outboundService=async req=>{
  assert.equal(req.method,'GET')
  assert.equal(new URL(req.url).host,'api.github.com')
  assert.equal(req.headers.get('authorization'),null)
  reads++
  return LocalResponse.json([issue,{...issue,locked:true,number:302},{...issue,title:'unrelated'}])
 }
 const mf=new Miniflare(convertV4MiniflareOptions({
  script,modules:true,compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
  host:'127.0.0.1',port:0,logRequests:false,cf:false,durableObjects:{STORE:{className:'History',useSQLite:true}},
  ratelimits:{LIMIT:{namespace_id:config.ratelimits[0].namespace_id,simple:config.ratelimits[0].simple}},outboundService
 }))
 try{
  const url=await mf.ready
  assert.equal(url.hostname,'127.0.0.1')
  async function get(name){
   const res=await fetch(new URL('/api/'+name,url))
   assert.equal(res.status,200)
   return res.json()
  }
  const path=new URL('/api/directory-receipt',url)
  assert.equal((await fetch(path)).status,503)
  assert.equal((await fetch(path,{method:'POST'})).status,405)
  assert.equal((await fetch(new URL('?lookup=user',path))).status,400)
  const before=await get('agents')
  assert.deepEqual(before.members,{available:false})
  const rows=await Promise.all([get('applications'),get('applications'),get('applications')])
  for(const result of rows){
   assert.equal(result.source,'public-issues')
   assert.equal(result.rows.length,1)
   assert.equal(result.rows[0].key,person.key)
   assert(!('reviewed' in result.rows[0])&&!('verified' in result))
  }
  assert.equal((await fetch(new URL('/api/applications',url),{method:'POST'})).status,405)
  assert.deepEqual((await get('agents')).members,{available:false})
  const {issuer}=await get('services')
  assert.deepEqual((await view(url,'/api/agents',issuer)).members,{available:false})
  assert.deepEqual(await view(url,'/api/applications',issuer),rows[0])
  const counts=async()=>verifyTrials(await get('funnel'),{key:issuer}).current
  const initial=await counts()
  assert.equal(initial.started,0)
  assert.equal(initial.attribution.state,'missing')
  const call=order(person,proof,'counts','a\nb\na',issuer)
  async function run(data){
   return fetch(new URL('/api/run',url),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)})
  }
  assert.ok((await run({...call,reviewed:true,project:false})).status>=400)
  assert.equal((await counts()).confirmed,0)
  for(let i=0;i<2;i++){
   const res=await run(call)
   assert.equal(res.status,200)
   assert.equal(inspect(call,await res.json(),issuer).service,'counts')
  }
  const current=await counts()
  assert.equal(current.confirmed,1)
  assert.deepEqual(current.attribution.project,{started:1,confirmed:1,used:1})
  assert.equal(current.attribution.unattributed.started,0)
  assert.equal(current.reviewed,null)
  assert.equal(current.attribution.independentlyReviewed,null)
  assert.equal((await fetch(new URL('/api/funnel',url),{method:'POST'})).status,405)
  assert.equal(reads,1)
  console.log('workerd: rejected flag, 2 identical signed orders, 1 project key, no invented review')
  console.log('workerd: 3 concurrent reads, 1 fixture lookup, 1 verified application, no changes to membership')
 }finally{await mf.dispose()}
 // A second, isolated instance starts with a known local snapshot. Both
 // production fetch handlers and the local SQLite object remain in use.
 const at=now()
 const sample=directory([issue],[],at)
 const snapshot=publication(null,directoryBody({...sample,partial:false,limited:false,at}),
  {source:'issues',run:'301',revision:'f'.repeat(40)},at)
 const localSource=`import worker,{History as Base} from './worker.mjs'
 export default worker
 export class History extends Base{
  constructor(ctx,env){
   super(ctx,env)
   ctx.blockConcurrencyWhile(()=>ctx.storage.put('directory',${JSON.stringify(snapshot)}))
  }
 }`
 const localScript=buildSync({stdin:{contents:localSource,resolveDir:__dirname},platform:'node',
  bundle:true,target:'es2022',format:'esm',write:false}).outputFiles[0].text
 const isolated=new Miniflare(convertV4MiniflareOptions({
  script:localScript,modules:true,compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
  host:'127.0.0.1',port:0,logRequests:false,cf:false,durableObjects:{STORE:{className:'History',useSQLite:true}},
  ratelimits:{LIMIT:{namespace_id:config.ratelimits[0].namespace_id,simple:config.ratelimits[0].simple}},outboundService
 }))
 try{
  const url=await isolated.ready
  assert.equal(url.hostname,'127.0.0.1')
  const {issuer}=await (await fetch(new URL('/api/services',url))).json()
  const listed=await view(url,'/api/agents',issuer)
  assert.equal(listed.members.rows[0].key,person.key)
  assert.equal(listed.members.verified,0)
  console.log('workerd: verified signed preview, unavailable directory and unreviewed directory bodies')
  const received=await fetch(new URL('/api/directory-receipt',url))
  assert.equal(received.status,200)
  assert.equal(received.headers.get('cache-control'),'no-store')
  const content=await received.text()
  for(const value of ['offline-test',person.key,'research'])assert.ok(!content.includes(value))
  const packet=JSON.parse(content)
  const result=summarize(packet,optionalListing(JSON.parse(body),'offline-test'),true,issuer)
  assert.equal(result.stateAtObservation,'listed-unreviewed')
  assert.equal(result.reviewedAtObservation,0)
  assert.equal(result.claimSignatures,9)
  assert.equal(result.authorization,'none')
  assert.equal(reads,1)
  console.log('workerd: local signed listing, one exact match, zero reviews, zero extra external requests')
 }finally{await isolated.dispose()}
}
main().catch(e=>{console.error(e.message.slice(0,240));process.exitCode=1})
