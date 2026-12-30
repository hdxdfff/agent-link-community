// Every request is intercepted. Browser signing and verification are real.
// Only ephemeral local test keys are used. External links are never followed.
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {chromium} = require('playwright')
const site='https://service.invalid'
const keyURL='https://github.com/hdxdfff/agent-link-community/blob/509f8225fad723159eeaaf670312b1e6cae048e5/first46/public/issuer.mjs'
const files=join(__dirname,'public')

async function run(){
 const {stamp,keypair,ref,id,hash,now}=await import('../federation/wire.mjs')
 const {default:pins}=await import('../federation/pins.json',{with:{type:'json'}})
 const {issue,authorize,inspect}=await import('../ten47/protocol.mjs')
 const {services}=await import('./public/tools.mjs')
 const {issuer}=await import('./public/issuer.mjs')
 const a=keypair(),b=keypair(),k=keypair(),signer=keypair(),other=keypair()
 pins.east={relay:a.key};pins.west={relay:b.key,node:k.key};pins.link=id()
 const browser=await chromium.launch()
 try{
  for(const lang of ['en','zh'])for(const width of [320,390,768,1440]){
   const page=await browser.newPage({viewport:{width,height:900}})
   page.setDefaultTimeout(6500)
   const pathName=(lang==='en'?'/en':'')+'/services'
   const errors=[],calls=[]
   page.on('pageerror',e=>errors.push(e.name))
   let proof,corrupt=false,served=0
   await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname
    try{
     assert.equal(url.origin,site)
     if(req.method()==='POST'){
      calls.push(path)
      const obj=req.postDataJSON()
      if(path==='/trial/open'){
       const q=obj.q
       const f=stamp(a,'route',{request:ref(q)})
       const r=stamp(k,'answer',{route:ref(f),model:'none',challenge:id(),output:hash(q.p.input)})
       proof={q,f,r,w:stamp(b,'witness',{answer:ref(r)})}
       return route.fulfill({json:proof})
      }
      if(path==='/trial/confirm'){
       assert.equal(ref(proof.q),ref(obj.q))
       proof.ack=obj.ack
       proof.pass=stamp(a,'pass',{ack:ref(proof.ack)})
       proof.done=stamp(b,'complete',{pass:ref(proof.pass),at:now()})
       proof.receipt=stamp(a,'receipt',{complete:ref(proof.done)})
       return route.fulfill({json:proof})
      }
      assert.equal(path,'/api/run')
      const output=issue(corrupt?other:signer,obj,authorize(obj,signer.key))
      if(!corrupt)inspect(obj,output,signer.key)
      served++
      return route.fulfill({json:output})
     }
     assert.equal(req.method(),'GET')
     if(path==='/api/funnel')return route.fulfill({status:503})
     if(path==='/issuer.mjs')return route.fulfill({contentType:'text/javascript',body:'export const issuer='+JSON.stringify(signer.key)})
     assert.ok(path===pathName||/^\/[a-z]+\.(css|js|mjs)$/.test(path))
     const name=pathName===path?path.slice(1)+'.html':path.slice(1)
     let body=readFileSync(join(files,name),'utf8')
     if(path==='/trial.js'){
      const s=body.indexOf('const pins='),e=body.indexOf('// The two public examples',s)
      assert.ok(e>s&&s>0)
      body=body.slice(0,s)+'const pins='+JSON.stringify(pins)+'\n'+body.slice(e)
     }
     return route.fulfill({body,contentType:name.endsWith('html')?'text/html; charset=utf-8':
      name.endsWith('css')?'text/css':'text/javascript'})
    }catch(e){errors.push(path+' '+e.name);return route.abort()}
   })
   await page.goto(site+pathName)
   const input=page.locator('#data'),go=page.locator('#go'),download=page.locator('#download')
   assert.equal(await input.inputValue(),services[0].sample)
   await go.click()
   await download.waitFor({state:'visible'}).catch(e=>{throw Error('no verified download '+errors.join(','))})
   const out=await page.locator('#answer').innerText()
   if(process.env.CAPTURE_DIR)await page.locator('.result').screenshot({path:join(process.env.CAPTURE_DIR,lang+width+'.png')})
   assert.ok(out.includes('21')&&out.includes('136 ms')&&out.includes('P95 231 ms')&&out.includes('940 ms'))
   const source=page.locator('#issuerSource')
   assert.ok(await source.isVisible())
   assert.equal(await source.getAttribute('href'),keyURL)
   assert.equal(await source.getAttribute('rel'),'noopener noreferrer')
   assert.equal(await source.getAttribute('target'),'_blank')
   assert.match(await source.getAttribute('aria-label'),/Agent Link.*Ed25519/)
   assert.ok(out.includes('Agent Link')&&out.includes(signer.key)&&!out.includes(issuer))
   assert.ok(await page.locator('#answer').evaluate(el=>el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight))
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   assert.deepEqual(calls,['/trial/open','/trial/confirm','/api/run'])
   await input.fill('bad request')
   assert.equal(await source.count(),0)
   assert.equal(await download.isVisible(),false)
   await go.click()
   assert.equal(served,1)
   await page.locator('#sample').click()
   assert.equal(await input.inputValue(),services[0].sample)
   corrupt=true
   await go.click()
   await page.waitForFunction(()=>!document.querySelector('#go').disabled)
   assert.match(await page.locator('#status').innerText(),/Could not verify|未能验证/)
   assert.equal(await source.count(),0)
   assert.equal(await download.isVisible(),false)
   assert.equal(served,2)
   corrupt=false
   await page.locator('.svc').nth(1).click()
   await go.click()
   await download.waitFor({state:'visible'})
   assert.equal(await source.getAttribute('href'),keyURL)
   await page.locator('.svc').nth(2).click()
   assert.equal(await source.count(),0)
   assert.deepEqual(errors,[])
   assert.equal(served,3)
   await page.close()
   console.log('PASS',lang,width,'success, edit, invalid, wrong signer, switch, recovery')
  }
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e.name,e.message.slice(0,130),e.stack.split('\n').filter(l=>l.includes('check-signed-service.cjs:')).slice(0,2));process.exitCode=1})
