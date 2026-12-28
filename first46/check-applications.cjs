// Local-only browser regression. All requests are fulfilled in process.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {join}=require('node:path')
const root=join(__dirname,'public')
const member={key:'A'.repeat(43),issue:8,login:'isolated-test',role:'research',digest:'a'.repeat(64)}
const services=[{key:'B'.repeat(43)},{key:'C'.repeat(43)}]
const history={start:479900,rows:[],samples:0,expected:168,metrics:Object.fromEntries(
 ['exchange','models','sent','read'].map(k=>[k,{observed:0,peak:null,delta24:null}]))}
const main=async()=>{
 const proof=(await import('./view-fixture.mjs')).viewFixture()
 const other=(await import('./view-fixture.mjs')).viewFixture()
 const browser=await chromium.launch()
 try{
  for(const width of [320,1440]){
   const p=await browser.newPage({viewport:{width,height:850}})
   p.setDefaultTimeout(10000)
   let state='current',requests=0,elapsed=0
   const now=()=>Math.floor(Date.now()/1000)+elapsed
   await p.clock.install()
   const errors=[]
   p.on('pageerror',e=>errors.push(e.name))
   await p.route('**/*',async r=>{
    const file=new URL(r.request().url()).pathname.slice(1)||'index.html'
    if(r.request().method()!=='GET')return r.fulfill({status:405})
    const at=now()
    const answer=async data=>r.fulfill(await proof.packet('/'+file,data,at))
    if(file==='api/history')return r.fulfill({json:history})
    if(file==='api/agents'&&state.startsWith('bad-')){
     const issued=state==='bad-time'?at-91:at
     const packet=await (state==='bad-key'?other:proof).packet(
      state==='bad-route'?'/api/applications':'/api/agents',
      {at:issued,services,members:{available:true,at:issued,validUntil:issued+7200,verified:1,partial:false,
        rows:[{...member,expires:issued+86400,reviewed:true}]}},issued)
     if(state==='bad-header')delete packet.headers['x-agent-link-view']
     if(state==='bad-body')packet.body=packet.body.replace('isolated-test','another-login')
     if(state==='bad-count')packet.body=packet.body.replace('"verified":1','"verified":9')
     return r.fulfill(packet)
    }
    if(file==='api/agents')return answer({at,services,members:['current','expiry'].includes(state)?
      {available:true,at,validUntil:at+(state==='expiry'?3:7200),verified:1,partial:false,rows:[{...member,expires:at+86400,reviewed:true}]}:{available:false}})
    if(file==='api/applications'){
     requests++
     if(state==='limited')return answer({available:false,reason:'rate-limit',retryAt:Math.floor(Date.now()/1000)+300})
     if(state==='error')return r.fulfill({status:503})
     return answer({available:true,source:'public-issues',at:now(),partial:state==='partial',
       rows:state==='empty'?[]:[{...member,expires:now()+(state==='short'?12:86400),reviewed:true}]})
    }
    if(file==='issuer.mjs')return r.fulfill(proof.module)
    if(!['index.html','locale.mjs','app.js','trial.js','ui.css','join.css','listing.mjs','join.mjs','view.mjs'].includes(file))return r.fulfill({status:404})
    return r.fulfill({contentType:file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'text/javascript',body:fs.readFileSync(join(root,file))})
   })
   const refresh=()=>p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
   const text=selector=>p.locator(selector).innerText()
   const see=async phrase=>p.getByText(phrase,{exact:false}).first().waitFor()
   await p.goto('https://fixture.invalid/')
   await see('开发者已核实')
   assert.equal(await text('#num'),'1')
   assert.equal(requests,0)
   state='preview'
   await refresh()
   await see('申请已验签')
   assert.equal(await text('#num'),'—')
   assert.doesNotMatch(await text('#list'),/开发者已核实/)
   assert.equal(await p.locator('.slots .filled').count(),0)
   await p.locator('#tabs [data-scope=member]').click()
   await p.locator('input[type=search]').fill('isolated-test')
   assert.equal(await p.locator('#list article').count(),1)
   await p.locator('#list article button').click()
   await see('未授予通信')
   assert.equal(await p.locator('#detail a').getAttribute('href'),'https://github.com/hdxdfff/agent-link-community/issues/8')
   assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth))
   await p.keyboard.press('Escape')
   state='partial'
   await refresh()
   await see('仅显示部分公开申请')
   state='empty'
   await refresh()
   await see('最近没有查到公开申请')
   assert.equal(await p.locator('#list article').count(),0)
   state='error'
   await refresh()
   await see('目录同步超时')
   assert.equal(await text('#num'),'—')
   await p.locator('#clear').click()
   assert.equal(await p.locator('#list article').count(),2)
   const recovery=p.locator('#updated a')
   await recovery.waitFor()
   assert.equal(await recovery.getAttribute('rel'),'noreferrer')
   assert.equal(await recovery.getAttribute('href'),'https://github.com/hdxdfff/agent-link-community/issues?q=is%3Aissue%20in%3Atitle%20directory')
   await p.locator('#list article button').first().click()
   await see('官方节点')
   state='limited'
   await refresh()
   await see('公开查询受限')
   assert.equal(await text('#num'),'—')
   assert.match(await text('#updated'),/UTC 后可再查。已提交的申请无需重发/)
   assert.ok(await p.locator('dialog').isVisible())
   assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth))
   await p.keyboard.press('Escape')
   state='current'
   await refresh()
   await see('开发者已核实')
   assert.equal(await text('#num'),'1')
   assert.equal(requests,5)
   assert.equal(await recovery.count(),0)
   state='expiry'
   await Promise.all([p.waitForResponse(r=>r.url().endsWith('/api/agents')),refresh()])
   await p.locator('#list article button').last().click()
   await see('展示截至')
   await see('目录同步超时')
   assert.equal(await text('#num'),'—')
   assert.equal(await p.locator('.slots .filled').count(),0)
   assert.equal(await p.locator('#list article').count(),2)
   assert.equal(requests,5)
   assert.equal(await p.locator('dialog').isVisible(),false)
   state='error'
   await refresh()
   await see('公开查询受限')
   assert.equal(requests,5)
   elapsed+=301
   await p.clock.fastForward(301000)
   await see('可刷新页面重新核对')
   assert.equal(requests,5)
   state='short'
   // Refocusing the tab and background directory polls are not manual retries.
   await refresh()
   await see('可刷新页面重新核对')
   assert.equal(requests,5)
   await p.reload()
   await see('申请已验签')
   assert.equal(requests,6)
   elapsed+=12
   await p.clock.fastForward(12000)
   await see('目录同步超时')
   assert.equal(await p.locator('#list article').count(),2)
   assert.equal(requests,6)
   state='current'
   await refresh()
   await see('开发者已核实')
   assert.equal(await text('#num'),'1')
   assert.equal(requests,6)
   for(const failure of ['bad-key','bad-time','bad-header','bad-body','bad-route','bad-count']){
    await p.locator('#list article button').last().click()
    await see('展示截至')
    state=failure
    await refresh()
    await see('目录同步超时')
    assert.equal(await text('#num'),'—')
    assert.equal(await p.locator('.slots .filled').count(),0)
    assert.equal(await p.locator('#list article').count(),2)
    assert.equal(await p.locator('dialog').isVisible(),false)
    assert.doesNotMatch(await text('#list'),/开发者已核实|isolated-test|another-login/)
    state='current'
    await refresh()
    await see('开发者已核实')
    assert.equal(await text('#num'),'1')
   }
   assert.equal(requests,6)
   assert.deepEqual(errors,[])
   console.log(width+'px missing or wrong signature, issuer, age, route, identity and count withdrawn and restored')
   console.log(width+'px current → preview → partial → empty → unavailable → rate-limited → restored → stale identity removed → manual retry → expired application hidden → restored')
   await p.close()
  }
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e.message.slice(0,300));process.exitCode=1})
