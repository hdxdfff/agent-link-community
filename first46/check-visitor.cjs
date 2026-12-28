// Browser integration in an isolated origin. All private test keys are generated
// in memory and the actual GitHub landing page is never contacted.
const {chromium}=require('playwright')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const {join}=require('node:path')
const source=join(__dirname,'public')
const english=process.argv.includes('--en')
const saved=process.argv.slice(2).find(x=>x!=='--en')
const word=(zh,en)=>english?en:zh
async function screenshot(page,label){
 if(saved)await page.screenshot({path:join(saved,label+'.png')})
}
;(async()=>{
 const {keypair,ref,now,stamp,hash,id,verifyProof,check}=await import('../federation/wire.mjs')
 const {directory,title,root}=await import('./directory.mjs')
 const proof=(await import('./view-fixture.mjs')).viewFixture()
 const pins=(await import('../federation/pins.json',{with:{type:'json'}})).default
 const a=keypair(),b=keypair(),west=keypair()
 Object.assign(pins,{east:{relay:a.key,node:a.key},west:{relay:b.key,node:west.key},link:id()})
 const browser=await chromium.launch()
 try{
 const context=await browser.newContext({viewport:{width:1440,height:900},locale:word('zh-CN','en-US')})
 const errors=[],posts=[],external=[],queries=[]
 let trial=null,mode='initial',row,hold,fail=true,outage=false,pending=null
 const origin='https://isolated.invalid'
 context.on('page',page=>{
  page.setDefaultTimeout(8000)
  page.on('pageerror',e=>errors.push(e.name))
 })
 await context.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url())
  if(url.origin!==origin){external.push(url.origin);return r.abort()}
  const path=url.pathname==='/en/'?'en/index.html':url.pathname.slice(1)||'index.html'
  const send=async json=>r.fulfill(path.startsWith('api/')?await proof.packet('/'+path,json,json.at):{json})
  if(req.method()==='POST'){
   posts.push(path)
   const input=req.postDataJSON()
   if(path==='trial/open'){
    const {q}=input
    if(outage){pending=q;return r.fulfill({status:503})}
    if(pending)assert.deepEqual(q,pending)
    const f=stamp(a,'route',{request:ref(q)})
    const reply=stamp(west,'answer',{route:ref(f),model:'none',challenge:id(),output:hash(q.p.input)})
    trial={q,f,r:reply,w:stamp(b,'witness',{answer:ref(reply)})}
    if(fail){fail=false;return send({...trial,w:f})}
    return send(trial)
   }
   assert.equal(path,'trial/confirm')
   assert.deepEqual(input.q,trial.q)
   trial.ack=input.ack
   trial.pass=stamp(a,'pass',{ack:ref(input.ack)})
   trial.done=stamp(b,'complete',{pass:ref(trial.pass),at:trial.q.p.at})
   trial.receipt=stamp(a,'receipt',{complete:ref(trial.done)})
   verifyProof(trial,a.key,b.key,west.key,pins.link)
   if(hold)await hold
   return send(trial)
  }
  if(path.startsWith('api/')){
   queries.push(url.pathname+url.search)
   if(path==='api/history')return r.fulfill({status:503})
   if(path==='api/applications'){
    if(mode==='preview')return send({available:true,source:'public-issues',at:now(),partial:true,rows:[{...row,reviewed:true}]})
    if(mode==='limited')return send({available:false,reason:'rate-limit',retryAt:now()+4})
    if(mode==='missing')return r.fulfill({status:503})
    return send({available:true,source:'public-issues',at:now(),partial:false,rows:[]})
   }
   assert.equal(path,'api/agents')
   if(mode==='invalid'){
    const at=now()
    const packet=await proof.packet('/api/agents',{at,services:[{key:a.key},{key:b.key}],members:{
     available:true,at,validUntil:at+7201,verified:1,partial:false,rows:[{...row,reviewed:true}]}},at)
    return r.fulfill({...packet,body:packet.body+' '})
   }
   const rows=mode==='listed'||mode==='reviewed'?[{...row,reviewed:mode==='reviewed'}]:
    mode==='different'?[{...row,digest:'a'.repeat(64),reviewed:true}]:[]
   const at=now()
   const members=mode==='missing'?{available:false}:{available:true,partial:false,at,rows,validUntil:at+7201,verified:rows.filter(x=>x.reviewed).length}
   return send({members,at,services:[{key:a.key},{key:b.key}]})
  }
  if(path==='issuer.mjs')return r.fulfill(proof.module)
  if(!['index.html','en/index.html','locale.mjs','app.js','trial.js','ui.css','join.css','join.mjs','listing.mjs','view.mjs'].includes(path))return r.fulfill({status:404})
  let content=fs.readFileSync(join(source,path),'utf8')
  if(path==='trial.js')content=content.replace(/const pins=\{[\s\S]*?\n\}/,'const pins='+JSON.stringify(pins))
  const type=path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':'text/javascript'
  await r.fulfill({body:content,contentType:type,headers:{'Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}})
 })
 const p=await context.newPage()
 const el=selector=>p.locator(selector)
 const text=(selector,expected)=>p.waitForFunction(([selector,expected])=>document.querySelector(selector).textContent.includes(expected),[selector,expected])
 const count=async n=>{
  await text('#tickets',String(n))
  assert.equal(await el('.tracks .verified').count(),n)
 }
 await p.goto(origin+word('/#apply','/en/#apply'))
 assert.equal(await p.locator('html').getAttribute('lang'),word('zh-CN','en'))
 await el('#try').click()
 await text('#ticketStage',word('未完成','Incomplete'))
 await count(0)
 assert.equal(await el('#consent').isVisible(),false)
 assert.deepEqual(posts,['trial/open'])
 await screenshot(p,'invalid')
 let release
 hold=new Promise(resolve=>{release=resolve})
 await el('#try').click()
 await count(4)
 await screenshot(p,'half')
 release()
 await count(8)
 assert.equal(await el('#proof').isVisible(),true)
 const [download]=await Promise.all([p.waitForEvent('download'),el('#proof').click()])
 const downloaded=JSON.parse(fs.readFileSync(await download.path(),'utf8'))
 assert.deepEqual(downloaded,trial)
 verifyProof(downloaded,a.key,b.key,west.key,pins.link)
 assert.equal(await p.locator('#sdkSlot a').count(),1)
 await p.waitForTimeout(300)
 await screenshot(p,'receipt')
 await el('#nextLink').click()
 await el('#recheck').click()
 await text('#proofStatus','8 / 8')
 assert.equal(posts.length,3)
 const login='Example-Collaborator'
 const fill=async(v,name)=>{
  await v.locator('#login').fill(name)
  await v.locator('#role').selectOption('development')
  await v.locator('#publish').click()
 }
 for(const name of ['-invalid','hdxdfff','a--b']){
  await fill(p,name)
  await p.waitForFunction(()=>document.querySelector('#explain').textContent.length>0)
  assert.equal(await el('#listingActions a').count(),0)
 }
 // Switch language through the production control. A second tab must restore
 // the exact same signed receipt, with no POST or exported private material.
 const [p2]=await Promise.all([context.waitForEvent('page'),el('.jnBar .lang').click()])
 await p2.locator('#consent').waitFor()
 assert.equal(await p2.locator('html').getAttribute('lang'),word('en','zh-CN'))
 assert.equal(await p2.locator('#agentKey').innerText(),await el('#agentKey').innerText())
 const [again]=await Promise.all([p2.waitForEvent('download'),p2.locator('#proof').click()])
 assert.deepEqual(JSON.parse(fs.readFileSync(await again.path(),'utf8')),downloaded)
 assert.equal(posts.length,3)
 await Promise.all([fill(p,login),fill(p2,login)])
 await text('#listingState',word('本机签名','Signed locally'))
 await p2.locator('#listingActions a').waitFor()
 const localURL=await el('#listingActions a').getAttribute('href')
 assert.equal(await p2.locator('#listingActions a').getAttribute('href'),localURL)
 assert.equal(posts.length,3)
 const url=new URL(localURL)
 assert.equal(url.origin+url.pathname,root+'/issues/new')
 assert.equal(url.searchParams.get('title'),title)
 const body=url.searchParams.get('body')
 const entry=JSON.parse(body)
 assert.deepEqual(Object.keys(entry).sort(),['claim','proof'])
 assert.deepEqual(entry.proof,downloaded)
 check(entry.claim,trial.q.p.key,'join46','at login scope audience receipt role')
 const mock={title,number:27,body,state:'open',user:{login,type:'User',id:411},created_at:new Date().toISOString(),html_url:root+'/issues/27'}
 row=directory([mock]).rows[0]
 assert.equal(row.login,login)
 await screenshot(p,'draft-ready')
 await p.reload()
 await text('#listingState',word('本机签名','Signed locally'))
 assert.equal(await el('#listingActions a').getAttribute('href'),localURL)
 assert.equal(posts.length,3)
 await p.evaluate(()=>{
  const a=document.querySelector('#listingActions a')
  a.addEventListener('click',e=>e.preventDefault(),{once:true})
  a.click()
 })
 await text('#listingActions',word('重新打开草稿','Reopen the draft'))
 await p.reload()
 await text('#listingActions',word('重新打开草稿','Reopen the draft'))
 await el('#nextLink').click()
 const refresh=async(state,message)=>{
  mode=state
  await el('#syncStatus').click()
  await p.waitForFunction(()=>!document.querySelector('#syncStatus').disabled)
  await text('#listingState',message)
 }
 const checks=()=>queries.filter(s=>s==='/api/applications').length
 const prior=checks()
 await p.setViewportSize({width:320,height:740})
 await refresh('limited',word('公开查询受限','Public lookup rate limited'))
 const tz=async selector=>(await el(selector).innerText()).match(/(?:UTC|GMT)(?:[+-][0-9:]+)?/)?.[0]
 assert.ok(await tz('#listingHint'))
 assert.equal(await tz('#listingHint'),await tz('#listingIdentity'))
 assert.equal((await el('#listingHint').innerText()).split(word('无需重发','Do not resubmit')).length,2)
 assert.equal(await el('#num').innerText(),'0')
 assert.equal(await el('#listingActions a:visible').count(),0)
 assert.equal(await p.evaluate(()=>document.body.scrollWidth),320)
 await el('#reviewDraft').scrollIntoViewIfNeeded()
 await screenshot(p,'limited-320')
 assert.equal(checks(),prior+1)
 await refresh('limited',word('公开查询受限','Public lookup rate limited'))
 assert.equal(checks(),prior+1)
 await text('#listingState',word('可重新核对','Ready to check again'))
 assert.equal(checks(),prior+1)
 await p.setViewportSize({width:1440,height:900})
 await refresh('preview',word('已找到公开申请','Public application found'))
 assert.equal(checks(),prior+2)
 assert.equal(await el('#listingActions a').getAttribute('href'),mock.html_url)
 await screenshot(p,'found')
 await refresh('listed',word('尚未通过','awaiting independent'))
 await refresh('reviewed',word('独立审核通过','independently reviewed'))
 await screenshot(p,'reviewed')
 const beforeInvalid=checks()
 await refresh('invalid',word('暂时无法','Directory unavailable'))
 assert.equal(await el('#listingActions a').count(),0)
 assert.equal(await el('#num').textContent(),'—')
 assert.equal(checks(),beforeInvalid)
 await refresh('reviewed',word('独立审核通过','independently reviewed'))
 await refresh('different',word('另一份登记','different listing'))
 assert.equal(await el('#listingActions a').count(),0)
 await refresh('missing',word('暂时无法','Directory unavailable'))
 await refresh('removed',word('尚未找到','No matching'))
 assert.equal(await el('#listingActions a').count(),0)
 await p.setViewportSize({width:320,height:740})
 await el('#reviewDraft').scrollIntoViewIfNeeded()
 await screenshot(p,'removed-320')
 assert.equal(await p.evaluate(()=>document.body.scrollWidth),320)
 const clear=async page=>{
  await page.locator('#forgetChoice summary').click()
  await page.locator('#forget').click()
 }
 await clear(p)
 await el('#draftForm').waitFor()
 await fill(p,'Example-Changed')
 await text('#listingIdentity','Example-Changed')
 await clear(p2)
 await p2.locator('#explain').filter({hasText:word('draft changed','变化')}).waitFor()
 await p.reload()
 await text('#listingIdentity','Example-Changed')
 const draftState=await p.evaluate(async()=>{
  const {store}=await import('/trial.js')
  const old=await store('get',null,'listing')
  const identity=await store('get')
  const invalid={...old,extra:true}
  await store('forget',old.claim.sig,'listing')
  await store('add',invalid,'listing')
  return {extractable:identity.privateKey.extractable,proof:!!identity.proof}
 })
 assert.deepEqual(draftState,{extractable:false,proof:true})
 await p.reload()
 await text('#explain',word('不匹配','another identity'))
 assert.equal(await el('#listingActions a').count(),0)
 await clear(p)
 await el('#draftForm').waitFor()
 await p.reload()
 await count(8)
 await el('#publish').waitFor()
 assert.deepEqual(posts,['trial/open','trial/open','trial/confirm'])
 // Start a renewal after advancing this isolated browser clock. An unsuccessful
 // transport must retain the export even over a reload, then retry the same ID.
 outage=true
 await p.addInitScript(()=>{const real=Date.now;Date.now=()=>real()+86500000})
 await p.reload()
 await text('#recheck',word('更新回执','Refresh with'))
 await el('#recheck').click()
 await text('#proofStatus',word('保留','remains visible'))
 await p.reload()
 await text('#out',word('更新尚未完成','resume the interrupted'))
 const [retained]=await Promise.all([p.waitForEvent('download'),el('#proof').click()])
 assert.deepEqual(JSON.parse(fs.readFileSync(await retained.path(),'utf8')),downloaded)
 outage=false
 await el('#recheck').click()
 await text('#proofStatus','8 / 8')
 assert.equal(trial.q.p.key,downloaded.q.p.key)
 assert.notEqual(trial.q.p.id,downloaded.q.p.id)
 assert.deepEqual(posts.slice(3),['trial/open','trial/open','trial/confirm'])
 assert.deepEqual(external,[])
 assert.ok(queries.every(path=>['/api/agents','/api/history?days=7','/api/applications'].includes(path)))
 assert.deepEqual(errors,[])
 console.log(JSON.stringify({isolated:true,bilingual:true,english,tampered:0,progress:4,verified:8,validatedDownload:true,concurrentDrafts:1,states:['limited','retry-ready','preview','listed','reviewed','invalid','reviewed','different','missing','removed'],invalidViewWithdrawn:true,staleRemovalBlocked:true,malformedDraftBlocked:true,publicPosts:0,receiptPreserved:true,interruptedRenewal:true,reusedReservation:true}))
 }finally{await browser.close()}
})().catch(e=>{console.error(e.name,e.message.split('\n')[0].slice(0,92),e.stack.split('\n').filter(x=>x.includes('check-visitor.cjs')).at(-1));process.exitCode=1})
