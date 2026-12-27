// Bounded loopback integration test. Uses the shipping Go client with an
// ephemeral, build-time transport override. Does not use a user's profile.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const crypto=require('node:crypto'),net=require('node:net'),cp=require('node:child_process')
const {setTimeout:delay}=require('node:timers/promises')
const {buildSync}=require('esbuild'),{Miniflare,convertV4MiniflareOptions}=require('miniflare')
const steps=Number(process.argv[2]||6),interval=Number(process.argv[3]||5)
function requireThat(ok,reason){if(!ok)throw Error(reason)}
requireThat(Number.isInteger(steps)&&steps>=5&&steps<=600&&Number.isInteger(interval)&&interval>=4&&interval<=300&&steps*interval<=79200,'choose 5–600 steps at 4–300 seconds, up to 22 hours')
const source=path.resolve(__dirname,'..'),client=path.resolve(source,'../click49')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'agent-link-endurance-'))
fs.chmodSync(dir,0o700)
const bin=path.join(dir,'loopback-client')
const children=new Set(),peers=new Set()
const emit=record=>console.log(JSON.stringify({utc:new Date().toISOString(),...record}))
async function until(test,msg,limit=25000){
 const end=Date.now()+limit
 do {if(await test())return;await delay(75)}while(Date.now()<end)
 throw Error(msg)
}
const oneLine=x=>String(x).replace(/[A-Za-z0-9_/-]{36,}/g,'[omitted]').split('#')[0].split('\n')[0].slice(0,155)
let endpoint,relay,gate,available=true
function link(socket){
 if(!available){socket.destroy();return}
 const other=net.connect({host:'127.0.0.1',port:Number(endpoint.port)})
 for(const c of [socket,other]){
  peers.add(c)
  c.once('error',()=>c.destroy())
  c.once('close',()=>{peers.delete(c);socket.destroy();other.destroy()})
 }
 socket.pipe(other).pipe(socket)
}
async function open(){
 const script=buildSync({entryPoints:[path.join(source,'entry.mjs')],platform:'node',bundle:true,target:'es2022',format:'esm',write:false}).outputFiles[0].text
 const config=JSON.parse(fs.readFileSync(path.join(source,'wrangler.jsonc'),'utf8'))
 const options={script,modules:true,compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
   host:'127.0.0.1',port:0,durableObjects:{NAMES:{className:'Names',useSQLite:true}},
   cf:false,logRequests:false,resourcePersistencePath:path.join(dir,'store'),ratelimits:{LIMIT:{namespace_id:config.ratelimits[0].namespace_id,simple:config.ratelimits[0].simple}}}
 const start=async()=>{try{relay=new Miniflare(convertV4MiniflareOptions(options))}catch(e){console.error(String(e.message).slice(-570));throw e};endpoint=await relay.ready;requireThat(endpoint.hostname==='127.0.0.1','nonlocal emulator')}
 await start()
 gate=net.createServer(link)
 await new Promise((res,rej)=>gate.listen(0,'127.0.0.1',res).once('error',rej))
 const address='127.0.0.1:'+gate.address().port
 const Replace={}
 function route(file,from,to){
  const src=path.join(client,file),dest=path.join(dir,file)
  const data=fs.readFileSync(src,'utf8')
  requireThat(data.split(from).length===2,'unexpected transport source')
  fs.writeFileSync(dest,data.replace(from,to))
  Replace[src]=dest
 }
 // Redirect the request URL only. Keep the signed directory audience.
 route('network.go','directory+"/v1/"+op','"http://'+address+'"+"/v1/"+op')
 route('live.go','wss://agent-link-names.agentlink-lab.workers.dev','ws://'+address)
 const overlay=path.join(dir,'overlay.json')
 fs.writeFileSync(overlay,JSON.stringify({Replace}))
 cp.execFileSync('go',['build','-p','3','-overlay',overlay,'-buildvcs=false','-o',bin,'.'],{cwd:client,timeout:180000})
 return async()=>{
   available=false
   for(const s of peers)s.destroy()
   await relay.dispose()
   await start()
   available=true
 }
}
async function device(name){
 const home=path.join(dir,name),descriptor=path.join(home,'running')
 const proc=cp.spawn(bin,['--background'],{env:{HOME:dir,AL49_HOME:home,PATH:process.env.PATH,NO_PROXY:'*'},stdio:'ignore'})
 children.add(proc)
 proc.on('exit',()=>children.delete(proc))
 await until(()=>fs.existsSync(descriptor),'no local port')
 const [url,ticket]=fs.readFileSync(descriptor,'utf8').split('#')
 requireThat(/^http:\/\/127\.0\.0\.1:\d+\/$/.test(url)&&ticket?.length===64,'local descriptor')
 async function api(op,fields={}){
  const res=await fetch(url+'local',{method:'POST',redirect:'error',headers:{Origin:url.slice(0,-1),'Content-Type':'application/json','X-Local':ticket},body:JSON.stringify({op,...fields}),signal:AbortSignal.timeout(28000)})
  const data=await res.json()
  if(!res.ok)throw Error(op+' '+res.status+' '+oneLine(data.error))
  return data
 }
 const state=await api('state')
 if(!state.name)await api('enroll',{Name:name,Code:crypto.randomBytes(32).toString('base64url')})
 const current=await api('state')
 requireThat(current.name===name,'unexpected account')
 const ready=async()=>until(async()=>(await api('watch')).Online,'live socket not restored')
 await ready()
 async function quit(){await api('quit');await until(()=>!children.has(proc),'client shutdown',4000)}
 return {api,ready,quit,name,card:current.card}
}
async function main(){
 const restart=await open()
 const devices=[await device('loopback_sender'),await device('loopback_peer')]
 const [left,right]=devices
 await left.api('invite',{Card:right.card})
 await right.api('invite',{Card:left.card})
 const epoch=(await left.api('threads'))[0]?.epoch
 requireThat(epoch,'friend relationship')
 const start=Date.now(),ledger=[],times=[]
 let restarts=0,offline=0,recovered=0,wakes=0,maxDrift=0
 const events=new Set()
 emit({phase:'ready',steps,interval,isolated:true})
 for(let i=0;i<steps;i++){
  const due=start+i*interval*1000
  if(Date.now()<due)await delay(due-Date.now())
  const drift=Math.max(0,Date.now()-due);maxDrift=Math.max(maxDrift,drift)
  const index=i%2,a=devices[index],b=devices[1-index]
  const p={Epoch:epoch,Card:b.card},q={Epoch:epoch,Card:a.card}
  let event='normal'
  if(i===2||i>2&&i%41===0){
   event='relay-restart';restarts++
   await restart()
   await Promise.all(devices.map(x=>x.ready()))
  }
  const offlineNow=i===3||i>3&&i%17===0
  if(offlineNow){await b.quit();event+='-offline';offline++}
  const prior=offlineNow?null:await b.api('watch')
  const text='星历 '+(i+1)+' / '+crypto.randomUUID(),t=Date.now()
  const id=await a.api('line',{...p,Text:text})
  requireThat(/^[0-9a-f]{64}$/.test(id)&&!events.has(id),'duplicate or invalid message id')
  events.add(id);ledger.push({id,text});if(ledger.length>100)ledger.shift()
  if(offlineNow){
   devices[1-index]=await device(b.name)
   requireThat(devices[1-index].card===b.card,'key changed on restart')
   recovered++
  }else{
   await until(async()=>{const rev=await b.api('watch');return rev.Online&&rev.Thread>prior.Thread},'no push')
   wakes++
  }
  const receiver=devices[1-index]
  requireThat((await receiver.api('inbox'))[epoch]===1,'unexpected unread count')
  const v=await receiver.api('sync',q)
  requireThat(v.rows.length===ledger.length&&v.rows.every((r,n)=>!r.invalid&&r.id===ledger[n].id&&r.text===ledger[n].text),'history diverged')
  const elapsed=Date.now()-t
  if(!offlineNow)times.push(elapsed)
  await receiver.api('opened',{...q,Items:[id]})
  await receiver.api('shown',{...q,Items:[id]})
  const result=await a.api('sync',{...p,After:v.after})
  requireThat(result.stages[id]==='opened'&&!result.rows.length,'unsigned or unwanted display receipt')
  requireThat(!(await receiver.api('inbox'))[epoch],'unread cursor failed')
  emit({turn:i+1,event,elapsed,drift,retained:v.rows.length})
 }
 const a=devices[0],b=devices[1]
 await a.api('drop',{Card:b.card})
 let blocked=false
 try{await b.api('sync',{Epoch:epoch,Card:a.card})}catch(e){blocked=e.message.startsWith('sync 400')}
 requireThat(blocked,'stale thread after drop')
 await Promise.all(devices.map(a=>a.quit()))
 times.sort((a,b)=>a-b)
 const quantile=p=>times[Math.ceil(times.length*p)-1]
 emit({phase:'complete',messages:events.size,seconds:(Date.now()-start)/1000,wakes,offline,recovered,restarts,maxDrift,p50:quantile(.5),p95:quantile(.95),revoked:blocked})
}
main().catch(e=>{emit({phase:'failed',error:oneLine(e.message)});process.exitCode=1}).finally(async()=>{
 for(const proc of children)proc.kill()
 for(const socket of peers)socket.destroy()
 if(gate)gate.close()
 if(relay)await relay.dispose()
 if(path.dirname(dir)===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('agent-link-endurance-'))fs.rmSync(dir,{recursive:true,force:true})
})
