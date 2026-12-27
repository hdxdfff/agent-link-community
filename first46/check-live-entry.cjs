// Opt-in production smoke check. One fixed trial and one counts call.
// Do not open a GitHub draft. No external applicant is created.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {join}=require('node:path')
const origin='https://agent-link-first.agentlink-lab.workers.dev'
;(async()=>{
 const dest=process.argv[3]
 const en=process.argv[4]==='--en',home=origin+(en?'/en/':'/')
 if(process.argv[2]!=='--live'||!dest||process.argv.length!==(en?5:4))throw Error('Pass --live and the name of a new local evidence directory. Add --en for the English entry.')
 const {verifyTrial}=await import('../first52/first-link.mjs')
 const {verifyProof}=await import('../federation/wire.mjs')
 const pins=require('../federation/pins.json')
 fs.mkdirSync(dest,{mode:0o700})
 const b=await chromium.launch()
 try{
  const p=await b.newPage({viewport:{width:1440,height:900},locale:en?'en-US':'zh-CN',acceptDownloads:true})
  const posts=[],errors=[],blocked=[]
  p.setDefaultTimeout(30000)
  p.on('pageerror',e=>errors.push(e.name))
  await p.route('**/*',r=>{
   const req=r.request(),u=new URL(req.url())
   if(u.origin!==origin){blocked.push(u.origin);return r.abort()}
   if(req.method()!=='GET'){
    if(req.method()!=='POST'||u.search||!['/trial/open','/trial/confirm','/api/run'].includes(u.pathname)||posts.includes(u.pathname)){
     blocked.push(u.pathname);return r.abort()
    }
    posts.push(u.pathname)
   }
   return r.continue()
  })
  async function receive(id,file){
   const [d]=await Promise.all([p.waitForEvent('download'),p.locator(id).click()])
   await d.saveAs(join(dest,file))
   return JSON.parse(fs.readFileSync(join(dest,file),'utf8'))
  }
  const shot=name=>p.screenshot({path:join(dest,name+'.png')})
  const text=(selector,want)=>p.waitForFunction(([selector,want])=>document.querySelector(selector).textContent.includes(want),[selector,want])
  await p.goto(home+'#apply',{waitUntil:'load'})
  await p.waitForFunction(()=>!document.querySelector('#try').disabled&&document.querySelector('#tickets').textContent==='0')
  await p.evaluate(()=>document.fonts.ready)
  assert.equal(await p.locator('html').getAttribute('lang'),en?'en':'zh-CN')
  if(en)assert.match(await p.innerText('#try'),/Run the check/)
  assert.equal(await p.isVisible('#consent'),false)
  assert.equal(await p.locator('.resources a').count(),4)
  assert.equal(await p.locator('.tracks .verified').count(),0)
  await shot('entry')
  const started=Date.now()
  await p.click('#try')
  await p.locator('#proof').waitFor({timeout:80000})
  const elapsed=Date.now()-started
  await p.waitForTimeout(370)
  await text('#out','8 / 8')
  assert.equal(await p.locator('.tracks .verified').count(),8)
  const proof=await receive('#proof','receipt.json')
  verifyProof(proof,pins.east.relay,pins.west.relay,pins.west.node,pins.link)
  await shot('complete')
  await p.click('#nextLink')
  assert.equal(await p.locator('#sdkSlot a').count(),1)
  await p.click('#recheck')
  await text('#proofStatus','8 / 8')
  await p.fill('#login','hdxdfff')
  await p.click('#publish')
  await text('#explain',en?'maintainer account':'维护账号')
  assert.equal(await p.locator('#listingActions a').count(),0)
  await p.fill('#login','')
  await p.reload()
  await p.locator('#proof').waitFor()
  await p.setViewportSize({width:390,height:844})
  await p.goto(home+'#apply')
  await p.locator('#apply').evaluate(e=>e.scrollIntoView())
  await p.waitForTimeout(650)
  await shot('restored')
  assert.equal(await p.evaluate(()=>document.body.scrollWidth),390)
  const again=await receive('#proof','restored.json')
  assert.deepEqual(again,proof)
  assert.deepEqual(posts,['/trial/open','/trial/confirm'])
  // Reopen the same trial in the other language. No new exchange is allowed.
  await p.goto(origin+(en?'/#apply':'/en/#apply'))
  await p.locator('#proof').waitFor()
  assert.equal(await p.locator('html').getAttribute('lang'),en?'zh-CN':'en')
  assert.deepEqual(await receive('#proof','other-language.json'),proof)
  assert.deepEqual(posts,['/trial/open','/trial/confirm'])
  await p.goto(home+'services?tool=counts')
  assert.equal(await p.locator('html').getAttribute('lang'),en?'en':'zh-CN')
  await text('#name',en?'Frequency':'事件频次')
  await p.click('#go')
  await p.locator('#download').waitFor()
  const service=await receive('#download','counts.json')
  assert.deepEqual(service.input.proof,proof)
  const v=verifyTrial(service)
  assert.equal(v.signatures,10)
  await shot('counts')
  assert.deepEqual(posts,['/trial/open','/trial/confirm','/api/run'])
  assert.deepEqual(blocked,[])
  assert.deepEqual(errors,[])
  const report={at:new Date().toISOString(),source:home,otherLanguageRestored:true,trialMs:elapsed,trialSignatures:8,restored:true,
   serviceSignatures:v.signatures,counts:v.counts,posts,directoryPosts:0,projectExcluded:true,modelCalls:0}
  fs.writeFileSync(join(dest,'public-report.json'),JSON.stringify(report,null,2)+'\n')
  console.log(JSON.stringify(report))
 }finally{await b.close()}
})().catch(e=>{console.error(e.name,e.message.split('\n')[0].slice(0,82),e.stack.split('\n').filter(x=>x.includes('check-live-entry.cjs')).at(-1));process.exitCode=1})
