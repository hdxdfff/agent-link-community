const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
// Offline browser regression test. Every request is intercepted locally.
const root=__dirname+'/public/'
const agents={members:{at:Math.floor(Date.now()/1000),available:true,partial:false,verified:0,rows:[]},
 services:[{key:'X'.repeat(43)},{key:'Y'.repeat(43)}]}
const history={start:479900,rows:[],samples:0,expected:168,metrics:Object.fromEntries(
 ['exchange','models','sent','read'].map(k=>[k,{observed:0,peak:null,delta24:null}]))}
;(async()=>{
 const proof=(await import('./view-fixture.mjs')).viewFixture()
 const b=await chromium.launch()
 try{
 for(const [width,height,target,action] of [[320,740,'apply'],[390,844,'apply'],[1440,940,'apply'],[1024,720,'trends'],[390,844,'apply','manual'],[390,844,'','link'],[390,844,'apply','failed']]){
  const p=await b.newPage({viewport:{width,height}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.name))
  await p.route('**/*',async r=>{
   let path=new URL(r.request().url()).pathname.slice(1)||'index.html'
   if(path.startsWith('api/')){
    await wait(path.endsWith('agents')?520:850)
    if(action==='failed')return r.fulfill({status:503})
    if(path==='api/agents'){
     const at=Math.floor(Date.now()/1000)
     return r.fulfill(await proof.packet('/'+path,{...agents,at,members:{...agents.members,at,validUntil:at+7201}},at))
    }
    return r.fulfill({json:history})
   }
   if(path==='issuer.mjs')return r.fulfill(proof.module)
   if(!['index.html','locale.mjs','app.js','trial.js','ui.css','join.css','listing.mjs','join.mjs','view.mjs'].includes(path))return r.fulfill({status:404})
   await r.fulfill({contentType:path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':'text/javascript',body:fs.readFileSync(root+path)})
  })
  await p.goto('https://isolated.invalid/'+(target?'#'+target:''),{waitUntil:'domcontentloaded'})
  await p.waitForTimeout(100)
  if(action==='manual'){
   await p.mouse.move(165,330);await p.mouse.wheel(0,-5000)
  }
  if(action==='link')await p.locator('a.enroll').first().click()
  if(action==='failed')await p.waitForFunction(()=>document.querySelector('#series').textContent.includes('暂不可用'))
  else await p.waitForFunction(()=>document.querySelector('#metrics')&&document.querySelectorAll('#list article').length===2)
  await p.waitForTimeout(160)
  const stats=await p.evaluate(()=>({y:document.querySelector('#try').getBoundingClientRect().top,trends:document.querySelector('#trends').getBoundingClientRect().top,size:document.body.scrollWidth,scroll:scrollY,links:[...document.querySelectorAll('.resources a')].map(a=>a.getClientRects().length)}))
  console.log(width,target,action||'deep',JSON.stringify(stats))
  assert.deepEqual(errors,[])
  assert(stats.size<=width)
  assert(stats.links.length===4&&stats.links.every(n=>n===1))
  if(action==='manual')assert(stats.scroll<40)
  else if(target==='trends')assert(Math.abs(stats.trends)<2)
  else assert(stats.y>0&&stats.y<height-50)
  await p.close()
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e.name,e.message.slice(0,160));process.exitCode=1})
