// Completely intercepted browser regression. Does not submit any trials.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const en=process.argv.includes('--en')
const pathName=en?'/en/services':'/services'
const dir=join(__dirname,'public')
async function main(){
 const {reportTrials,projectMarker}=await import('./activation.mjs')
 const {keypair,now}=await import('../federation/wire.mjs')
 const {fingerprint}=await import('../ten47/protocol.mjs')
 const issuer=keypair(),keys=Array.from({length:4},()=>keypair().key)
 const tags=keys.map(fingerprint),t=now(),day=Math.floor(t/86400)
 const events=tags.map((tag,i)=>({tag,at:t-80,done:1,used:i!==3}))
 const projects=[{marker:projectMarker(tags[0]),until:(day+4)*86400}]
 const directory={at:t-500,partial:false,limited:false,rows:[{key:keys[1],expires:t+420,reviewed:true,reviewedUntil:t+200}]}
 const browser=await chromium.launch()
 try{
  for(const width of [320,390,1440]){
   const page=await browser.newPage({viewport:{width,height:860},locale:'zh-CN'})
   const errors=[],misses=[]
   page.on('pageerror',e=>errors.push(e.name))
   page.setDefaultTimeout(10000)
   let state='complete',requests=0
   await page.clock.install({time:new Date(t*1000)})
   await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname
    if(url.origin!=='https://trial.invalid'||req.method()!=='GET'){misses.push(path);return route.abort()}
    if(path==='/issuer.mjs')return route.fulfill({contentType:'text/javascript',body:'export const issuer='+JSON.stringify(issuer.key)})
    if(path==='/api/funnel'){
     requests++
     const snapshot=structuredClone(directory)
     if(state==='partial')snapshot.partial=true
     if(state==='conflict')snapshot.rows[0].key=keys[0]
     if(state==='expired')snapshot.at=t-7210
     if(state==='empty')snapshot.rows=[]
     const at=await page.evaluate(()=>Math.floor(Date.now()/1000))
     const report=reportTrials(state==='impostor'?keypair():issuer,state==='empty'?[]:events,snapshot,[{day,hits:7}],at,projects)
     if(state==='tampered')report.pages[0].hits++
     if(state==='old')delete report.observation
     return route.fulfill({json:report})
    }
    if(!/^\/[a-z]+\.(js|css|mjs)$/.test(path)&&path!==pathName){misses.push(path);return route.abort()}
    const name=path===pathName?path.slice(1)+'.html':path.slice(1)
    return route.fulfill({body:readFileSync(join(dir,name)),contentType:
     name.endsWith('html')?'text/html; charset=utf-8':name.endsWith('css')?'text/css':'text/javascript'})
   })
   async function view(mode,expected){
    state=mode
    if(page.url()==='about:blank')await page.goto('https://trial.invalid'+pathName+'#conversion')
    else await page.reload()
    await page.waitForFunction(expected=>document.querySelector('#breakdown').textContent.includes(expected),expected).catch(async e=>{console.error(mode,requests,errors,await page.innerText('#breakdown'));throw e})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
   }
   const counters=()=>page.locator('#stats b').allTextContents()
   await view('complete',en?'independently reviewed 1':'已独立复核 1 把')
   assert.deepEqual(await counters(),['4','4','3','1','1'])
   assert.match(await page.innerText('#breakdown'),en?/project tests 1, unclassified 2/:/自测 1 把，未归类 2 把/)
   assert.match(await page.innerText('#views'),en?/Verified ·/:/统计已验签/)
   if(process.env.CAPTURE_DIR)await page.locator('#conversion').screenshot({path:join(process.env.CAPTURE_DIR,width+'.png')})
   await page.clock.fastForward(94000)
   assert.deepEqual(await counters(),[])
   assert.match(await page.innerText('#breakdown'),en?/Reading expired/:/已过期/)
   await page.locator('#data').fill('142 301 118')
   await page.click('#verifyStats')
   await page.waitForFunction(()=>document.querySelector('#views').textContent.includes(document.documentElement.lang==='en'?'Verified ·':'统计已验签'))
   assert.equal(await page.inputValue('#data'),'142 301 118')
   assert.deepEqual(await counters(),['4','4','3','1','1'])
   for(const mode of ['tampered','impostor','old']){
    await view(mode,en?'Could not verify':'暂不可核验')
    assert.deepEqual(await counters(),[])
    assert.equal(await page.innerText('#views'),'')
   }
   for(const mode of ['partial','expired','conflict']){
    await view(mode,en?'directory counts':'暂不显示目录数字')
    assert.deepEqual(await counters(),['4','4','3','—','—'])
   }
   await view('empty',en?'unclassified 0':'未归类 0 把')
   assert.deepEqual(await counters(),['0','0','0','0','0'])
   await view('complete',en?'independently reviewed 1':'已独立复核 1 把')
   assert.deepEqual(await counters(),['4','4','3','1','1'])
   assert.deepEqual(errors,[]);assert.deepEqual(misses,[]);assert.equal(requests,10)
   console.log(width,'px: 10 requests with signed/invalid fixtures and in-place refresh, expiration, reload, no trial posts')
   await page.close()
  }
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
