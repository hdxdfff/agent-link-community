// Two fresh desktop profiles, a local Names Worker with SQLite, and a deliberately
// failing loopback link. Use the build-time redirect only in this test binary.
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const cp=require('node:child_process')
const http=require('node:http')
const crypto=require('node:crypto')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {setTimeout:delay}=require('node:timers/promises')
const {buildSync}=require('esbuild')
const {Miniflare,convertV4MiniflareOptions}=require('miniflare')
const {chromium}=require('playwright')

const base=path.resolve(__dirname,'..')
const client=path.resolve(base,'../click49')
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'agent-link-confirm-'))
fs.chmodSync(scratch,0o700)
const bin=path.join(scratch,'isolated-client')
const children=new Set()
const recorded=[]
const failures=[]
let relay,gate,endpoint,browser,mode='normal',held=false
async function eventually(fn,label,ms=18000){
 const end=Date.now()+ms
 do{if(await fn())return;await delay(50)}while(Date.now()<end)
 throw new Error(label)
}

async function localRequest(req,res){
 assert.equal(req.method,'POST')
 assert.match(req.url,/^\/v1\/[a-z]+$/)
 const parts=[]
 for await(const chunk of req)parts.push(chunk)
 const body=Buffer.concat(parts)
 assert(!body.includes('draft-only-')&&!body.includes('draft50')&&!body.includes('DraftID'),'local draft leaked to relay')
 if(mode==='offline'){res.writeHead(503).end();return}
 const line=req.url==='/v1/line'
 if(line){
  const sent=JSON.parse(body.toString('utf8')).msg
  assert.equal(sent.p.kind,'line50')
  assert.ok(!body.includes('private chat sample'))
  recorded.push(crypto.createHash('sha256').update(body).digest('hex'))
  if(mode==='before'){res.writeHead(503).end();return}
 }
 const upstream=await fetch(new URL(req.url,endpoint),{method:'POST',headers:{'Content-Type':'application/json'},
  body,redirect:'error',signal:AbortSignal.timeout(10000)})
 const answer=Buffer.from(await upstream.arrayBuffer())
 if(line){
  assert.equal(upstream.status,200)
  if(mode==='after'){res.writeHead(503).end();return}
  if(mode==='crash'){
   held=true
   await Promise.race([once(res,'close'),delay(2500)])
   res.destroy()
   return
  }
 }
 res.writeHead(upstream.status,{'Content-Type':'application/json'}).end(answer)
}

async function initialize(){
 const cfg=JSON.parse(fs.readFileSync(path.join(base,'wrangler.jsonc')))
 const script=buildSync({entryPoints:[path.join(base,'entry.mjs')],bundle:true,target:'es2022',format:'esm',platform:'node',write:false}).outputFiles[0].text
 relay=new Miniflare(convertV4MiniflareOptions({modules:true,script,compatibilityDate:cfg.compatibility_date,
  compatibilityFlags:cfg.compatibility_flags,cf:false,logRequests:false,host:'127.0.0.1',port:0,
  resourcePersistencePath:path.join(scratch,'store'),durableObjects:{NAMES:{className:'Names',useSQLite:true}},
  ratelimits:{LIMIT:{namespace_id:cfg.ratelimits[0].namespace_id,simple:cfg.ratelimits[0].simple}}}))
 endpoint=await relay.ready
 assert.equal(endpoint.hostname,'127.0.0.1')
 gate=http.createServer((req,res)=>localRequest(req,res).catch(()=>{failures.push('unexpected loopback result');res.destroy()}))
 gate.listen(0,'127.0.0.1')
 await once(gate,'listening')
 const Replace={}
 function route(name,from,to){
  const file=path.join(client,name),dest=path.join(scratch,name),data=fs.readFileSync(file,'utf8')
  assert.equal(data.split(from).length,2)
  fs.writeFileSync(dest,data.replace(from,to))
  Replace[file]=dest
 }
 // Redirect the request URL only. Keep the signed directory audience.
 route('network.go','directory+"/v1/"+op','"http://127.0.0.1:'+gate.address().port+'"+"/v1/"+op')
 route('live.go','wss://agent-link-names.agentlink-lab.workers.dev','ws://127.0.0.1:'+endpoint.port)
 const overlay=path.join(scratch,'overlay.json')
 fs.writeFileSync(overlay,JSON.stringify({Replace}))
 cp.execFileSync('go',['build','-p','3','-overlay',overlay,'-buildvcs=false','-o',bin,'.'],{cwd:client,timeout:160000})
 browser=await chromium.launch()
}

async function desktop(name,owner){
 const home=path.join(scratch,name),file=path.join(home,'running')
 const old=fs.existsSync(file)&&fs.readFileSync(file,'utf8')
 const proc=cp.spawn(bin,['--background'],{env:{AL49_HOME:home,HOME:scratch,PATH:process.env.PATH,NO_PROXY:'*'},stdio:'ignore'})
 children.add(proc)
 proc.once('exit',()=>children.delete(proc))
 await eventually(()=>fs.existsSync(file)&&fs.readFileSync(file,'utf8')!==old,'client did not start')
 const [url,ticket]=fs.readFileSync(file,'utf8').split('#')
 assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/$/)
 assert.equal(ticket?.length,64)
 async function api(op,fields={}){
  const res=await fetch(url+'local',{method:'POST',headers:{'Content-Type':'application/json',Origin:url.slice(0,-1),'X-Local':ticket},
   body:JSON.stringify({op,...fields}),redirect:'error',signal:AbortSignal.timeout(25000)})
  if(!res.ok)throw Error('local request failed: '+op)
  return res.json()
 }
 if(!(await api('state')).name){
  if(owner){
   const Name=owner.name
   const {code:Code,key}=await api('join',{Name})
   const {card:Card,key:preview}=await owner.api('preview',{Code})
   assert.equal(preview,key)
   await owner.api('attach',{Code,Card})
   await api('connect',{Name})
  }else await api('enroll',{Name:name,Code:crypto.randomBytes(32).toString('base64url')})
 }
 const state=await api('state')
 assert.equal(state.name,owner?.name||name)
 async function page(w){
  const tab=await browser.newPage({viewport:{width:w,height:w===1440?940:w>600?920:844}})
  tab.setDefaultTimeout(14000)
  tab.on('pageerror',()=>failures.push('client script error'))
  await tab.route('**/*',r=>{
   const u=new URL(r.request().url())
   if(u.origin!==url.slice(0,-1))return r.abort()
   if(u.pathname==='/v1/directory')return r.fulfill({json:{rows:[]}})
   return r.continue()
  })
  await tab.goto(url+'#'+ticket)
  await tab.waitForSelector('#network')
  await tab.locator('#publish').click()
  await tab.waitForSelector('#room[open]')
  await tab.waitForFunction(()=>!!document.querySelector('#room .lines p'))
  return tab
 }
 async function quit(){
  await api('quit')
  await eventually(()=>!children.has(proc),'did not stop')
 }
 async function crash(){
  proc.kill('SIGKILL')
  await eventually(()=>!children.has(proc),'test process did not exit')
 }
 return {api,quit,crash,page,name,card:state.card,read:()=>fs.readFileSync(path.join(home,'state.json'),'utf8')}
}
const send=async(tab,text)=>{
 await tab.locator('.compose textarea').fill(text)
 await tab.locator('.compose .primary').click()
}
const expectText=(tab,part)=>tab.waitForFunction(v=>document.querySelector('.compose output')?.textContent.includes(v),part)
async function inspect(tab,width,state){
 const metrics=await tab.evaluate(()=>{
  const rect=s=>document.querySelector(s)?.getBoundingClientRect()
  const box=rect('#room'),text=rect('.compose textarea'),action=rect('.compose .primary'),cancel=rect('.compose output button')
  return {inside:box.left>=-1&&box.right<=innerWidth+1&&document.body.scrollWidth<=innerWidth+1,
   fits:action.right<innerWidth&&text.right<=action.left&&text.width>90&&(!cancel||cancel.right<innerWidth&&cancel.bottom<innerHeight)}
 })
 assert.deepEqual(metrics,{inside:true,fits:true})
 if(process.env.AL_TEST_SHOTS==='yes')await tab.screenshot({path:'confirm-'+state+'-'+width+'.png'})
}
// Drive the real client, ensuring local read progress follows the viewport,
// including non-contiguous messages and an independent process restart.
async function unreadViews(){
 const sender=await desktop('polar_light')
 let reader=await desktop('river_stone')
 await sender.api('invite',{Card:reader.card})
 await reader.api('invite',{Card:sender.card})
 const epoch=(await sender.api('threads'))[0].epoch
 const x={Card:reader.card,Epoch:epoch},y={Card:sender.card,Epoch:epoch}
 const ids=[]
 for(let i=0;i<12;i++){
  const body=(i+1)+' · '+['今天核对两条不同的轨道记录。','时间以接收端的记录为准。','请保留离线前的那一条，不要覆盖。'][i%3]
  ids.push(await sender.api('line',{...x,Text:body+'\n'+'这是加密私信测试。'.repeat(9)}))
 }
 assert.equal((await reader.api('inbox'))[epoch],12)
 const timeline=await reader.api('sync',y)
 await reader.api('shown',{...y,Items:[ids[0],ids[11]]})
 assert.equal((await reader.api('inbox'))[epoch],10)
 const first=timeline.rows[1].seq
 await reader.quit()
 reader=await desktop('river_stone')
 assert.equal((await reader.api('inbox'))[epoch],10)
 const tab=await reader.page(390)
 await tab.waitForFunction(()=>document.querySelectorAll('.bubble').length===12)
 const visible=()=>tab.evaluate(()=>{
  const root=document.querySelector('.lines').getBoundingClientRect()
  return [...document.querySelectorAll('.bubble')].filter(el=>{
   const r=el.getBoundingClientRect()
   return Math.min(root.bottom,r.bottom)-Math.max(root.top,r.top)>=Math.min(root.height,r.height)*.65
  }).map(el=>Number(el.dataset.seq))
 })
 const start=await visible()
 assert.equal(start[0],first,'open on oldest unread after a non-contiguous restart')
 assert.ok(start.length>0&&start.length<10,'expected more than a screenful')
 await tab.locator('.peer').click()
 await delay(950)
 assert.equal((await reader.api('inbox'))[epoch],10,'covered messages were marked read')
 await tab.locator('.identity button').click()
 await eventually(()=>JSON.parse(reader.read()).Views[epoch].Seqs.includes(first),'visible rows not recorded')
 const remaining=10-start.length
 assert.equal((await reader.api('inbox'))[epoch],remaining)
 await tab.waitForFunction(n=>document.querySelector('.rooms b').textContent===String(n),remaining)
 await inspect(tab,390,'oldest-unread')
 await tab.locator('.lines').evaluate(el=>{el.scrollTop=el.scrollHeight})
 await delay(960)
 const end=await visible()
 const viewed=new Set([timeline.rows[0].seq,timeline.rows[11].seq,...start,...end])
 const count=12-viewed.size
 assert.ok(count>0&&count<remaining)
 assert.equal((await reader.api('inbox'))[epoch],count)
 const stages=(await sender.api('sync',x)).stages
 assert.ok(ids.every(id=>stages[id]==='opened'),'unexpected public display acknowledgement')
 await tab.close()
 await reader.quit()
 reader=await desktop('river_stone')
 const wide=await reader.page(1366)
 const middle=timeline.rows.find(r=>!viewed.has(r.seq))
 await wide.waitForFunction(seq=>{
  const top=document.querySelector('.lines').getBoundingClientRect().top
  const box=document.querySelector('.bubble[data-seq="'+seq+'"]')?.getBoundingClientRect()
  return box&&box.top>=top&&box.top<top+55
 },middle.seq)
 await wide.waitForFunction(n=>document.querySelector('.rooms b').textContent===String(n),count)
 await inspect(wide,1366,'resume-hole')
 await wide.close()
 await sender.api('drop',{Card:reader.card})
 assert.deepEqual(await reader.api('inbox'),{})
 await reader.quit()
 await sender.quit()
 console.log('12 private messages. Non-consecutive progress resumed at the oldest unseen row on narrow and wide screens. Covered rows and skipped rows stayed unread. No display proof sent.')
}
async function main(){
 await initialize()
 if(process.argv.includes('--drafts')||process.argv.includes('--draft-devices')){
  const {resume,devices}=require('./drafts.cjs')
  await (process.argv.includes('--drafts')?resume:devices)({desktop,eventually,recorded,expectText,mode:v=>{mode=v}})
  assert.deepEqual(failures,[])
  return
 }
 if(process.argv.includes('--read-window')){await unreadViews();assert.deepEqual(failures,[]);return}
 let a=await desktop('local_alder')
 const b=await desktop('local_hazel')
 await a.api('invite',{Card:b.card})
 await b.api('invite',{Card:a.card})
 const epoch=(await a.api('threads'))[0].epoch
 const x={Card:b.card,Epoch:epoch},y={Card:a.card,Epoch:epoch}
 const peer=async()=> (await b.api('sync',y)).rows
 const txt='private chat sample · 只是私信，不运行工具'
 mode='after'
 let tab=await a.page(1366)
 await send(tab,txt)
 await tab.waitForSelector('.bubble.own')
 await tab.waitForFunction(()=>!document.querySelector('.compose textarea').value)
 assert.equal((await peer()).length,1)
 assert.equal(recorded.length,2)
 assert.equal(recorded[0],recorded[1])
 assert.equal(JSON.parse(a.read()).Flights,undefined)
 await inspect(tab,1366,'recovered')
 console.log('Dropped both responses after commit. One signed line recovered in desktop chat.')
 mode='before'
 await send(tab,txt+' · 2')
 await expectText(tab,'尚未确认')
 assert.equal((await peer()).length,1)
 assert.equal(recorded.length,4)
 assert.equal(recorded[2],recorded[3])
 assert(!a.read().includes('private chat sample'))
 await inspect(tab,1366,'pending')
 const changed=(await a.api('sync',x)).pending.id
 await tab.close()
 await a.quit()
 a=await desktop('local_alder')
 tab=await a.page(320)
 await expectText(tab,'尚未确认')
 await inspect(tab,320,'pending')
 const full=await tab.locator('.compose textarea').evaluate(e=>e.scrollHeight<=e.clientHeight+1)
 assert.ok(full,'short message clipped on a narrow screen')
 assert.equal(await tab.locator('.compose textarea').inputValue(),txt+' · 2')
 assert.equal(recorded.length,4)
 tab.once('dialog',d=>d.dismiss())
 await tab.locator('.compose .primary').click()
 assert.equal(recorded.length,4)
 mode='normal'
 tab.once('dialog',d=>d.accept())
 await tab.locator('.compose .primary').click()
 await tab.waitForFunction(()=>document.querySelectorAll('.bubble.own').length===2)
 assert.equal(recorded.length,5)
 assert.equal(recorded[2],recorded[4])
 let history=await peer()
 assert.equal(history.length,2)
 assert.equal(history[1].id,changed)
 await inspect(tab,320,'recovered')
 console.log('Two missed posts. Reopened profile, canceled once and retried the exact ciphertext. One new entry.')
 await tab.close()
 mode='crash'
 const dying=a.api('line',{...x,Text:txt+' · 3'}).then(()=>true,()=>false)
 await eventually(()=>held,'no simulated crash window')
 await a.crash()
 assert.equal(await dying,false)
 assert.equal(recorded.length,6)
 assert(!a.read().includes('private chat sample'))
 assert.ok(JSON.parse(a.read()).Flights[epoch])
 mode='normal'
 a=await desktop('local_alder')
 tab=await a.page(390)
 await tab.waitForFunction(()=>document.querySelectorAll('.bubble.own').length===3)
 assert.equal(recorded.length,6)
 assert.equal(JSON.parse(a.read()).Flights,undefined)
 history=await peer()
 assert.equal(history.length,3)
 assert.equal(history[2].text,txt+' · 3')
 await inspect(tab,390,'recovered')
 console.log('Forced process exit between relay commit and response. No repost after restart.')
 mode='before'
 const long=txt+' · 4\n'+('恢复后逐字核对。'.repeat(46))+'结尾'
 assert(Buffer.byteLength(long)<1400)
 await send(tab,long)
 await expectText(tab,'尚未确认')
 await inspect(tab,390,'pending')
 const longView=await tab.locator('.compose textarea').evaluate(e=>{
  e.scrollTop=e.scrollHeight
  return e.readOnly&&e.value.endsWith('结尾')&&e.scrollTop>0&&e.offsetHeight<=158
 })
 assert.ok(longView,'long pending message should be readable and scrollable')
 tab.once('dialog',d=>d.accept())
 await tab.locator('.compose output button').click()
 await expectText(tab,'已清除')
 assert.equal(JSON.parse(a.read()).Flights,undefined)
 assert.equal(recorded.length,8)
 assert.equal((await peer()).length,3)
 mode='normal'
 await b.api('drop',{Card:a.card})
 await tab.waitForFunction(()=>document.querySelector('.compose .primary')?.disabled&&document.querySelectorAll('.bubble').length===0,null,{timeout:18000})
 assert(!(await tab.locator('.compose textarea').inputValue()))
 await assert.rejects(a.api('sync',x))
 await tab.close()
 await a.quit()
 await b.quit()
 assert.deepEqual(failures,[])
 console.log('Explicit local discard left the peer unchanged. Revoked thread closed. 3 deliveries, 0 model requests.')
}
main().catch(e=>{
 const lines=String(e.stack).split('\n')
 console.error(e.name,lines[0].replace(/[a-zA-Z0-9_/-]{32,}/g,'[omitted]').split('#')[0].slice(0,96),
  lines.filter(x=>/\/(?:recover-send|drafts)\.cjs/.test(x)).map(x=>x.split('/').pop().split('#')[0]).slice(0,3))
 process.exitCode=1
}).finally(async()=>{
 if(browser)await browser.close()
 for(const x of children)x.kill()
 if(gate){gate.closeAllConnections();gate.close()}
 if(relay)await relay.dispose()
 fs.rmSync(scratch,{force:true,recursive:true})
})
