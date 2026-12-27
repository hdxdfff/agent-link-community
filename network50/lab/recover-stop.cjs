// Two new desktop profiles, a local service Worker, and lost responses at
// three different points. All storage, keys and listeners are temporary.
// Never point this test at an installed client, real profile or live relay.
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const cp=require('node:child_process')
const http=require('node:http')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {setTimeout:delay}=require('node:timers/promises')
const {buildSync}=require('esbuild')
const {Miniflare,convertV4MiniflareOptions}=require('miniflare')

const root=path.resolve(__dirname,'../..')
const client=path.join(root,'click49'),market=path.join(root,'open48')
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'agent-link-cancel-'))
fs.chmodSync(scratch,0o700)
const binary=path.join(scratch,'local-client')
const children=new Set()
const trace=[]
let relay,gate,script,phase='boot',first,delivered,workerStarts=0
const eventually=async(fn,label,ms=18000)=>{
 const end=Date.now()+ms
 do{
  const value=await fn()
  if(value)return value
  await delay(60)
 }while(Date.now()<end)
 throw Error(label)
}

async function restartRelay(){
 if(relay)await relay.dispose()
 const config=JSON.parse(fs.readFileSync(path.join(market,'wrangler.jsonc')))
 const {namespace_id,simple}=config.ratelimits[0]
 relay=new Miniflare({...convertV4MiniflareOptions({
  host:'127.0.0.1',port:0,workers:[{name:'local',modules:true,script,
   compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
   durableObjects:{DESK:{className:'Desk',useSQLite:true}},ratelimits:{LIMIT:{namespace_id,simple}}}]
 }),cf:false,logRequests:false,resourcePersistencePath:path.join(scratch,'shared'),
  isolatedResourcePersistencePath:path.join(scratch,'node')})
 assert.equal((await relay.ready).hostname,'127.0.0.1')
 workerStarts++
}

const send=(url,body)=>relay.dispatchFetch('https://service.invalid'+url,{
 method:'POST',headers:{'Content-Type':'application/json'},body,redirect:'manual'
})
async function link(req,res){
 assert.equal(req.method,'POST')
 assert.match(req.url,/^\/v1\/[a-z]+$/)
 const op=req.url.slice(4)
 const chunks=[]
 for await(const b of req)chunks.push(b)
 const body=Buffer.concat(chunks)
 const m=JSON.parse(body)
 assert.equal(m.p.aud,'https://agent-link-open.agentlink-lab.workers.dev')
 assert(!body.includes('sample-plaintext'))
 trace.push({phase,op})
 if(op==='call'&&!first)first=body
 if((op==='call'&&phase==='drop-request')||phase==='offline'){
  res.writeHead(503).end()
  return
 }
 const upstream=await send(req.url,body)
 const b=Buffer.from(await upstream.arrayBuffer())
 assert.equal(upstream.status,200)
 if((op==='call'&&phase==='drop-answer')||(op==='stop'&&phase==='drop-notice')){
  if(op==='stop')delivered=JSON.parse(b)
  res.writeHead(503).end()
  return
 }
 res.writeHead(200,{'Content-Type':'application/json'}).end(b)
}

async function setup(){
 script=buildSync({entryPoints:[path.join(market,'worker.mjs')],bundle:true,format:'esm',
  platform:'node',target:'es2022',write:false}).outputFiles[0].text
 await restartRelay()
 gate=http.createServer((req,res)=>link(req,res).catch(()=>{
  trace.push({phase,op:'error'})
  res.destroy()
 }))
 gate.listen(0,'127.0.0.1')
 await once(gate,'listening')
 const address='127.0.0.1:'+gate.address().port
 const Replace={}
 function route(file,from,to){
  const src=path.join(client,file),dest=path.join(scratch,file)
  const data=fs.readFileSync(src,'utf8')
  assert.equal(data.split(from).length,2)
  fs.writeFileSync(dest,data.replace(from,to))
  Replace[src]=dest
 }
 // Change only transport targets. Keep all signature domains and checks.
 route('wire.go','market+op','"http://'+address+'/v1/"+op')
 route('network.go','directory+"/v1/"+op','"http://'+address+'/v1/"+op')
 route('live.go','wss://agent-link-names.agentlink-lab.workers.dev','ws://'+address)
 const overlay=path.join(scratch,'overlay.json')
 fs.writeFileSync(overlay,JSON.stringify({Replace}))
 cp.execFileSync('go',['build','-p','3','-overlay',overlay,'-buildvcs=false','-o',binary,'.'],
  {cwd:client,env:{...process.env,GOPROXY:'off',GOTOOLCHAIN:'local'},timeout:160000})
}

async function desktop(name){
 const home=path.join(scratch,name),file=path.join(home,'running')
 const old=fs.existsSync(file)&&fs.readFileSync(file,'utf8')
 const child=cp.spawn(binary,['--background'],{env:{
  AL49_HOME:home,HOME:scratch,PATH:process.env.PATH,NO_PROXY:'*'},stdio:'ignore'})
 children.add(child)
 const exit=once(child,'exit').then(()=>children.delete(child))
 await eventually(()=>fs.existsSync(file)&&fs.readFileSync(file,'utf8')!==old,'local client start')
 const [url,key]=fs.readFileSync(file,'utf8').split('#')
 assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/$/)
 assert.equal(key.length,64)
 async function api(op,data={},expected=200){
  const r=await fetch(url+'local',{method:'POST',headers:{
   'Content-Type':'application/json',Origin:url.slice(0,-1),'X-Local':key},
   body:JSON.stringify({op,...data}),redirect:'error',signal:AbortSignal.timeout(15000)})
  assert.equal(r.status,expected)
  return r.json()
 }
 async function stop(crash=false){
  if(crash)child.kill('SIGKILL')
  else await api('quit')
  await exit
 }
 return {api,stop}
}

async function exercise(admitted){
 first=delivered=null
 trace.length=0
 phase='setup'
 const suffix=admitted?'after':'before'
 let caller=await desktop('from-'+suffix),host=await desktop('to-'+suffix)
 const {card}=await caller.api('state')
 await host.api('publish',{Card:card,Kind:'bytes',Minutes:15,Limit:2,Listed:0})
 const service=await host.api('state')
 const ID=service.host.ID
 assert.match(ID,/^[0-9a-f]{64}$/)
 const Card=ID+'|'+service.card
 // The authorized provider goes offline before the original request.
 await host.stop()
 phase=admitted?'drop-answer':'drop-request'
 await caller.api('call',{Card,Text:'sample-plaintext'},400)
 const before=await caller.api('state')
 assert(before.out.Pending&&first)
 assert.deepEqual(before.out.Pending,JSON.parse(first))
 const job=before.out.Job
 phase='offline'
 await caller.api('cancel',{ID:job},400)
 const local=await caller.api('state')
 assert(!local.out.Pending&&!local.out.Done&&local.out.Stop.Stage==='pending')
 assert.equal(local.checkCode,before.checkCode)
 await caller.stop(true)
 phase='drop-notice'
 caller=await desktop('from-'+suffix)
 await eventually(()=>delivered,'stop not replayed after crash')
 assert.equal(delivered.state,admitted?'cancelled':'blocked')
 assert.deepEqual(delivered.stop,local.out.Stop.Intent)
 await caller.stop(true)
 await restartRelay()
 phase='recover'
 caller=await desktop('from-'+suffix)
 const final=await eventually(async()=>{
  const s=await caller.api('state')
  if(s.out.Done)return s
 },'second restart did not recover stop')
 assert.equal(final.out.Job,job)
 assert.equal(final.out.Stop.Stage,delivered.state)
 assert.deepEqual(final.out.Stop.Intent,delivered.stop)
 assert(!final.out.Stop.Claim&&!final.out.Stop.Noticed&&!final.out.Pending&&!final.result)
 assert.equal(trace.filter(x=>x.op==='call'&&!['drop-answer','drop-request'].includes(x.phase)).length,0)
 // Deliver the held bytes outside the desktop only after recovery.
 const late=await send('/v1/call',first)
 assert.equal(late.status,410)
 await late.arrayBuffer()
 assert.equal(trace.filter(x=>x.op==='claim'||x.op==='answer').length,0)
 phase='fresh'
 host=await desktop('to-'+suffix)
 await caller.api('call',{Card,Text:'sample-plaintext'})
 const next=await eventually(async()=>{
  const s=await caller.api('state')
  if(s.result)return s
 },'no response to new authorized request',26000)
 assert.notEqual(next.out.Job,job)
 assert.equal(next.result,'16 bytes')
 await caller.api('confirm',{ID:next.out.Job,Decision:'accept'})
 assert((await caller.api('state')).out.Receipt)
 assert.equal((await host.api('state')).host.Left,1)
 await host.api('withdraw',{ID})
 await host.stop()
 await caller.stop()
 assert.equal(trace.filter(x=>x.op==='error').length,0)
 for(const op of ['claim','answer','confirm'])assert.equal(trace.filter(x=>x.op===op).length,1)
 console.log(JSON.stringify({admitted,requesterCrashes:2,relayRestarts:1,
  recovered:delivered.state,repostsAfterStop:0,delayedRequest:late.status,originalClaims:0,
  newRequestAccepted:true,withdrawn:true}))
}

async function run(){
 try{
  await setup()
  await exercise(false)
  await exercise(true)
  assert.equal(workerStarts,3)
 }finally{
  for(const p of children)p.kill('SIGKILL')
  if(gate){gate.closeAllConnections();gate.close()}
  if(relay)await relay.dispose()
  fs.rmSync(scratch,{recursive:true,force:true})
 }
}
run().catch(e=>{
 const frame=String(e.stack).match(/recover-stop\.cjs:\d+:\d+/)?.[0]
 console.error(phase,e.name,frame,trace.map(t=>t.op).slice(-14))
 process.exitCode=1
})
