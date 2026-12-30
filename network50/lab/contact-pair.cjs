// Two stock desktop processes and the real Names worker, with test-only
// transports pinned to loopback. This harness needs an isolated Linux namespace.
'use strict'
const fs=require('node:fs')
const {join}=require('node:path')
const os=require('node:os')
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const {setTimeout:wait}=require('node:timers/promises')
const {chromium}=require('playwright')
const {Miniflare,convertV4MiniflareOptions}=require('miniflare')
const show=process.argv[2]==='--open'
const verify=['--verify','--model','--host'].includes(process.argv[2])
const rehearse=process.argv[2]==='--rehearse'
const root=show?'/practice':'/tmp/practice', visible=show||rehearse
const processes=new Set(), views=new Set()
const flags={side:'setup',headed:visible,case:'startup'}
const evidence=[]
let relay
const note=(name)=>{flags.case=name}
const must=(x)=>{if(!x)throw Error('check failed')}
const until=async(fn,ms=14500)=>{
 const end=Date.now()+ms
 do{if(await fn())return;await wait(90)}while(Date.now()<end)
 throw Error('time')
}
const log=value=>{
 const line=JSON.stringify(value)+'\n'
 if(!show&&fs.existsSync('/report'))fs.writeFileSync('/report/result.json',line)
 process.stdout.write(line)
}
const prefs={locale:'zh-CN',timezoneId:'Asia/Shanghai',serviceWorkers:'block'}
async function serve(){
 const config=JSON.parse(fs.readFileSync('/pair/names.json'))
 relay=new Miniflare(convertV4MiniflareOptions({
  script:fs.readFileSync('/pair/relay.mjs','utf8'),modules:true,compatibilityDate:config.date,
  compatibilityFlags:config.flags,host:'127.0.0.1',port:42479,cf:false,logRequests:false,
  durableObjects:{NAMES:{className:'Names',useSQLite:true}},
  resourcePersistencePath:join(root,'store'),
  ratelimits:{LIMIT:{namespace_id:config.limits.namespace_id,simple:config.limits.simple}}
 }))
 const url=await relay.ready
 must(url.hostname==='127.0.0.1'&&url.port==='42479')
}
async function start(name){
 flags.side=name
 const home=join(root,name),file=join(home,'running')
 // There is exactly one installation per namespace and one runner per
 // persistent practice directory. Ignore a descriptor left by a hard exit.
 if(fs.existsSync(file))fs.unlinkSync(file)
 const proc=spawn('/pair/client',['--background'],{env:{HOME:'/tmp',AL49_HOME:home,PATH:'/usr/bin',NO_PROXY:'*'},stdio:'ignore'})
 processes.add(proc)
 const exited=once(proc,'exit').then(()=>processes.delete(proc))
 await until(()=>fs.existsSync(file)&&fs.readFileSync(file,'utf8').includes('#'))
 const [base,entry]=fs.readFileSync(file,'utf8').split('#')
 must(/^http:\/\/127\.0\.0\.1:\d+\/$/.test(base)&&entry?.length===64)
 async function api(op,fields={}){
  const res=await fetch(base+'local',{method:'POST',redirect:'error',headers:{Origin:base.slice(0,-1),'Content-Type':'application/json','X-Local':entry},
    body:JSON.stringify({op,...fields}),signal:AbortSignal.timeout(23000)})
  if(!res.ok){flags.op=op;flags.code=res.status;throw Error('api')}
  return res.json()
 }
 const before=await api('state')
 const alias=before.name||before.instant
 must(/^al_[a-z2-7]{13}$/.test(alias))
 const online=async()=>until(async()=>(await api('watch')).Online)
 if(before.name)await online()
 async function close(){
   await api('quit')
   await exited
 }
 let existing
 async function open(side){
  if(existing&&!existing.isClosed())return existing
  const wide=Number(process.argv[3])||1920, high=Number(process.argv[4])||1080
  const width=Math.max(594,Math.floor(wide/2)-20),height=Math.max(640,high-112)
  const args=['--disable-background-networking','--no-first-run','--disable-extensions','--disable-dev-shm-usage']
  if(visible)args.push('--ozone-platform=x11','--app=about:blank','--window-size='+width+','+height,
    '--window-position='+(12+side*Math.floor(wide/2))+',64')
  const ctx=await chromium.launchPersistentContext('',{headless:!visible,args,
    ...prefs,viewport:visible?null:{width:920,height:894}})
  views.add(ctx)
  const p=ctx.pages()[0]||await ctx.newPage()
  existing=p
  if(!visible)await ctx.grantPermissions(['clipboard-read','clipboard-write'],{origin:base.slice(0,-1)})
  else if(rehearse)await ctx.addInitScript(()=>{
   let last=''
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{last=s},readText:async()=>last}})
  })
  ctx.on('close',()=>views.delete(ctx))
  p.setDefaultTimeout(16000)
  if(!show)p.on('response',async response=>{
   if(response.ok()||new URL(response.url()).pathname!=='/local')return
   try{
    const op=response.request().postDataJSON().op
    const limited=String((await response.json()).error).includes('频繁')
    flags.http={op:/^[A-Za-z]{1,24}$/.test(op)?op:'unknown',status:response.status(),limited}
   }catch{}
  })
  await p.route('**/*',r=>{
    const u=new URL(r.request().url())
    if(u.origin!==base.slice(0,-1))return r.abort()
    if(u.pathname==='/v1/directory')return r.fulfill({json:{rows:[]}})
    return r.continue()
  })
  await p.goto(base+'#'+entry)
  await p.locator('#network').waitFor()
  await p.locator('h1.address').waitFor()
  if(before.name&&!show)await p.locator('#people [data-epoch]').first().waitFor()
  if(visible){
    const session=await ctx.newCDPSession(p)
    const result=await session.send('Browser.getWindowForTarget')
    await session.send('Browser.setWindowBounds',{windowId:result.windowId,bounds:{windowState:'normal'}})
    await session.send('Browser.setWindowBounds',{windowId:result.windowId,bounds:{left:12+side*Math.floor(wide/2),top:62,width,height}})
  }
  return p
 }
 return {api,open,close,online,name:alias,proc,card:before.card,restored:!!before.name}
}
async function firstConnection(a,b){
 note('zero-login')
 const left=await a.open(0),right=await b.open(1)
 for(const [p,c] of [[left,a],[right,b]]){
  must(await p.locator('h1.address').textContent()==='@'+c.name)
  must(!(await c.api('state')).name)
  must(await p.locator('dialog[open]').count()===0)
 }
 await shot(left,'fresh')
 if(!visible){
  await right.setViewportSize({width:390,height:795})
  await shot(right,'fresh-narrow')
  must(await right.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await right.setViewportSize({width:920,height:894})
 }
 note('copy public address')
 await right.bringToFront()
 await right.locator('#publish').click()
 await right.getByText(/地址已复制/).first().waitFor()
 const address=await right.evaluate(()=>navigator.clipboard.readText())
 must(address==='@'+b.name)
 must((await b.api('state')).name===b.name)
 await b.online()
 note('find by address')
 await left.bringToFront()
 await left.locator('#contact').click()
 await left.locator('#handle').fill(address)
 await left.locator('#searchName').click()
 await left.locator('#sheet').getByText('发送好友申请').waitFor()
 must(!(await a.api('state')).name)
 await left.locator('#sheet').getByText('发送好友申请').click()
 await left.locator('#people').getByText('等待对方确认').waitFor()
 await a.online()
 note('mutual consent')
 await right.bringToFront()
 await right.locator('#people').getByText('核对并接受').click()
 await right.locator('#sheet').getByText('确认接受').click()
 for(const [p,c] of [[left,a],[right,b]]){
  await p.locator('#people [data-epoch]').first().waitFor()
  must((await c.api('state')).name===c.name)
  must((await c.api('contactLinks')).contacts.length===0)
 }
 await shot(right,'friends')
 evidence.push('no-sign-in','no-manual-registration','address-to-friend','zero-grants-by-default')
}
async function chat(p){
 await p.locator('#people [data-epoch]').first().click()
 await p.locator('#room[open] .compose textarea').waitFor()
}
async function write(p,text){
 await p.locator('.compose textarea').fill(text)
 await p.locator('.compose .primary').click()
 await p.waitForFunction(()=>!document.querySelector('.compose textarea').value)
}
async function received(p,text){
 await p.locator('.lines .bubble').filter({hasText:text}).first().waitFor({timeout:21000})
}
async function shot(p,idx){
 if(!show&&fs.existsSync('/report'))await p.screenshot({path:join('/report',idx+'.png'),animations:'disabled'})
}
async function approve(p,kind='bytes'){
 await p.locator('#people').getByRole('button',{name:'长期连接',exact:true}).click()
 await p.locator('#sheet select').first().selectOption(kind)
 await shot(p,'authorize')
 await p.getByRole('button',{name:'同意并开启'}).click()
 await p.locator('#sheet button').filter({hasText:'撤销'}).waitFor()
 await p.locator('#close').click()
}
async function check(a,b){
 note('two apps')
 const left=await a.open(0)
 let right=await b.open(1)
 note('authorize')
 await approve(right,'host')
 await left.locator('#people').getByRole('button',{name:'测试连接',exact:true}).click()
 await left.locator('#sheet').getByText('对端主机已响应').waitFor({timeout:26000})
 await shot(left,'confirmed')
 const granted=(await b.api('contactLinks')).contacts[0]
 must(granted.kind==='host'&&granted.remaining===19)
 must((await a.api('contactLinks')).contacts.length===0)
 await left.locator('#close').click()
 await b.api('stopContact',{ID:granted.id})
 evidence.push('background-verified-primary-receipt')
 await approve(right)
 await approve(left,'receipt')
 const info=async c=>(await c.api('contactLinks')).contacts[0]
 const before=await info(b)
 must(before.remaining===20&&before.active)
 await chat(left)
 await chat(right)
 note('ordinary outbound')
 await write(left,'你好，北京 37')
 await received(right,'你好，北京 37')
 note('ordinary inbound')
 await write(right,'收到 37，天津见')
 await received(left,'收到 37，天津见')
 await wait(1000)
 must((await info(b)).remaining===20&&(await info(a)).remaining===20)
 await shot(left,'ordinary-left')
 await shot(right,'ordinary-right')
 evidence.push('ordinary-roundtrip-no-action')
 note('addressed')
 await write(left,'@AI A中')
 await received(left,'已收到，共 4 字节。')
 await write(right,'@AI 在吗')
 await received(right,'已收到你的消息。')
 await wait(1600)
 must((await info(a)).remaining===19&&(await info(b)).remaining===19)
 await shot(right,'authorized')
 evidence.push('mutual-nonrecursive')
 note('stop right')
 await right.context().close()
 await b.close()
 note('queue offline')
 await write(left,'@AI 北京 37')
 note('restart')
 b=await start('tianjin')
 must(b.card===beforeCard&&b.restored)
 note('receive after restart')
 await received(left,'已收到，共 9 字节。')
 right=await b.open(1)
 await chat(right)
 await received(right,'@AI 北京 37')
 const now=await info(b)
 must(now.id===before.id&&now.until===before.until&&now.remaining===18)
 evidence.push('offline-restart-same-permission')
 await shot(left,'restart')
 note('stop contact')
 await right.keyboard.press('Escape')
 await right.locator('#room').waitFor({state:'hidden'})
 await right.getByRole('button',{name:'管理长期连接'}).click()
 await right.locator('#sheet button').filter({hasText:'撤销'}).click()
 await right.locator('#sheet').getByText(/还没有长期连接/).waitFor()
 await right.locator('#close').click()
 await right.context().close()
 await b.close()
 note('after stop')
 await write(left,'@AI stop')
 note('after-stop-relaunch')
 b=await start('tianjin')
 right=await b.open(1)
 await chat(right)
 note('after-stop-read')
 await received(right,'@AI stop')
 await wait(5100)
 must(!(await info(b)))
 const texts=await left.locator('.lines .bubble').allTextContents()
 must(texts.filter(t=>t.includes('已收到，共')).length===2)
 must(texts.filter(t=>t.includes('助手 ·')).length===3)
 note('ordinary-after-stop-send')
 await write(right,'仍然可以正常聊天')
 note('ordinary-after-stop-read')
 await received(left,'仍然可以正常聊天')
 evidence.push('revocation-survives-restart-chat-remains')
 log({pass:true,checks:evidence,distinctProcesses:a.proc.pid!==b.proc.pid,distinctIdentities:a.card!==b.card,withoutOAuth:true})
}
async function actualModel(a,b){
 note('local-model')
 const left=await a.open(0)
 let right=await b.open(1)
 await approve(right,'translate')
 await chat(left)
 await chat(right)
 const info=async c=>(await c.api('contactLinks')).contacts[0]
 const first=await info(b)
 must(first.kind==='translate'&&first.model==='qwen3:8b'&&first.remaining===20)
 async function reply(n,word) {
  await until(async()=>((await left.locator('.lines .bubble').allTextContents()).filter(t=>t.includes('助手 ·')).length===n),84000)
  const s=(await left.locator('.lines .bubble').allTextContents()).filter(t=>t.includes('助手 ·')).at(-1)
  must(s.includes(word)&&/[A-Za-z]{3,}/.test(s))
  await until(async()=>(await info(b)).remaining===20-n)
 }
 note('translation-one')
 await write(left,'@AI 火车上有 37 位乘客。')
 await reply(1,'37')
 evidence.push('real-local-inference')
 note('pause-receiver')
 await right.context().close()
 await b.close()
 await write(left,'@AI 北京办公室有 28 台电脑。')
 b=await start('tianjin')
 note('translation-two')
 await reply(2,'28')
 const last=await info(b)
 must(last.id===first.id&&last.until===first.until&&b.restored&&beforeCard===b.card)
 evidence.push('same-grant-after-restart')
 await shot(left,'qwen')
 note('local-stop')
 await b.api('stopContact',{ID:first.id})
 await write(left,'@AI 不需要翻译 93。')
 await wait(5300)
 must(!(await info(b))&&(await left.locator('.lines .bubble').allTextContents()).filter(t=>t.includes('助手 ·')).length===2)
 evidence.push('revoked')
 log({pass:true,checks:evidence,model:'qwen3:8b',distinctProcesses:a.proc.pid!==b.proc.pid,distinctIdentities:a.card!==b.card,withoutOAuth:true})
}
async function cloudComputer(a){
 note('desktop first use')
 const p=await a.open(0)
 await p.locator('#publish').click()
 await p.getByText(/地址已复制/).first().waitFor()
 await a.online()
 const peer='@'+a.name
 const home=join(root,'remote-host')
 function call(op,addr,input=''){
  const child=spawn('/pair/client',['host',op,...(addr?[addr]:[])],{env:{AGENT_LINK_HOST_HOME:home,HOME:'/tmp',PATH:'/usr/bin',NO_PROXY:'*'},stdio:['pipe','pipe','pipe']})
  processes.add(child)
  let raw='',err=''
  child.stdout.on('data',b=>raw+=b.toString())
  child.stderr.on('data',b=>err+=b.toString())
  child.stdin.end(input)
  const done=once(child,'close').then(([code])=>{
   processes.delete(child)
   return {code,rows:raw.trim().split('\n').filter(Boolean).map(s=>JSON.parse(s)),error:err?JSON.parse(err).error:''}
  })
  return {done,child,read:()=>raw}
 }
 note('host address')
 const identity=await call('address').done
 const target=identity.rows[0].address
 must(identity.code===0&&target!==peer&&identity.rows[0].key!==a.card.split('.')[1])
 must((await call('send',peer,'no consent').done).code===1)
 note('request and accept')
 const link=call('link',peer)
 await until(()=>link.read().includes('"waiting_for_acceptance"'))
 must((await call('contacts').done).error==='check_profile_or_busy')
 const row=p.locator('#people article').filter({hasText:target})
 await row.getByText('核对并接受').click()
 await p.locator('#sheet').getByText('确认接受').click()
 await until(()=>link.read().includes('"queued"'))
 must(!link.read().includes('peer_decrypted'))
 await chat(p)
 await received(p,'主机连接测试 · ')
 const proof=await link.done
 must(proof.code===0&&proof.rows[2].state==='peer_decrypted'&&proof.rows[1].id===proof.rows[2].id)
 evidence.push('isolated-client-profiles','consent-required','lock-on-concurrent-use','queue-is-not-receipt','primary-host-receipt')
 note('client-to-host')
 await write(p,'发给另一台主机 47')
 const read=await call('receive',peer).done
 must(read.code===0&&read.rows[0].messages.filter(m=>m.untrusted_text==='发给另一台主机 47').length===1&&read.rows[0].receiptsSubmitted===1)
 const after=await call('receive',peer).done
 must(after.code===0&&after.rows[0].receiptsSubmitted===0)
 note('host-to-client')
 const response=await call('send',peer,'另一台主机回复 47\n').done
 must(response.code===0&&response.rows[0].state==='queued')
 await received(p,'另一台主机回复 47')
 const again=await call('address').done
 must(target===again.rows[0].address&&identity.rows[0].key===again.rows[0].key)
 const counts=await a.api('contactLinks')
 must(!counts.contacts.length)
 must((await call('send',peer,'@AI 不执行').done).error==='invalid_text')
 evidence.push('bidirectional-text','no-model-or-oauth','restart-with-same-keys','no-duplicate-confirmation')
 await shot(p,'host')
 note('revoke')
 must((await call('disconnect',peer).done).code===0)
 must((await call('send',peer,'stopped').done).code===1)
 must((await call('receive',peer).done).code===1)
 must((await a.api('threads')).length===0)
 evidence.push('post-revoke-send-and-read-denied')
 log({pass:true,checks:evidence,isolated:true,physicalHosts:1,withoutOAuth:true})
}
let beforeCard
async function main(){
 process.umask(0o077)
 must((show||verify||rehearse)&&process.platform==='linux'&&Object.keys(os.networkInterfaces()).every(n=>n==='lo'))
 fs.mkdirSync(root,{recursive:true})
 note('relay')
 await serve()
 note('pair')
 const a=await start('beijing')
 if(process.argv[2]==='--host')return cloudComputer(a)
 const b=await start('tianjin')
 beforeCard=b.card
 must(a.card!==b.card&&a.proc.pid!==b.proc.pid)
 if(!a.restored&&!b.restored){
  if(show){
   // The open mode uses two dedicated, sample-only identities and never
   // drives the user's clipboard, real contact list or model permissions.
   await a.api('instant',{Name:a.name})
   await b.api('instant',{Name:b.name})
   await a.api('invite',{Card:b.card})
   await b.api('invite',{Card:a.card})
   await Promise.all([a.online(),b.online()])
  }else await firstConnection(a,b)
 }
 if(show&&(!a.restored!==!b.restored)){
  const views=[await a.open(0),await b.open(1)]
  while(views.some(p=>!p.isClosed()))await wait(600)
  await Promise.allSettled([a.close(),b.close()])
  return
 }
 const x=await a.api('threads'),y=await b.api('threads')
 const paired=x.length===1&&y.length===1&&x[0].epoch&&x[0].epoch===y[0].epoch
 if(!show)must(paired)
 if(process.argv[2]==='--model')return actualModel(a,b)
 if(!show)return check(a,b)
 note('opening')
 const left=await a.open(0),right=await b.open(1)
 if(paired){
  await chat(left)
  await chat(right)
 }
 console.log('两个本机客户端已打开。关闭两个窗口后，本机中继退出。')
 while(!left.isClosed()||!right.isClosed())await wait(600)
 await Promise.allSettled([a.close(),b.close()])
}
async function finish(){
 for(const c of views)await c.close().catch(()=>{})
 for(const child of processes)child.kill('SIGTERM')
 if(relay)await relay.dispose()
}
main().catch(e=>{log({pass:false,step:flags,error:e.name,prior:evidence});process.exitCode=1}).finally(finish)
