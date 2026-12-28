// Localized directory, shared trial and signed services. Offline by default.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {readFileSync,writeFileSync}=require('node:fs')
const {join}=require('node:path')
const live=process.argv[2]==='--live'
const origin=live?'https://agent-link-first.agentlink-lab.workers.dev':'https://isolated.invalid'
const root=join(__dirname,'public')
const save=process.env.CAPTURE_DIR
const screens=live?[[1440,900],[390,844],[320,740]]:[[320,740],[360,800],[390,844],[740,800],[768,880],[860,820],[901,740],[1024,768],[1280,830],[1440,900]]
const fixture={members:{at:Math.floor(Date.now()/1000),available:true,partial:false,verified:0,rows:[]},
 services:[{key:'X'.repeat(43),relay:'a'},{key:'Y'.repeat(43),relay:'b'}]}
const history={start:479900,rows:[],samples:0,expected:168,metrics:Object.fromEntries(
 ['exchange','models','sent','read'].map(k=>[k,{observed:0,peak:null,delta24:null}]))}
async function main(){
 const proof=(await import('./view-fixture.mjs')).viewFixture()
 const browser=await chromium.launch()
 const audit=[]
 try{
  for(const lang of ['en','zh-CN']){
   const en=lang==='en',prefix=en?'/en/':'/'
   const page=await browser.newPage({viewport:{width:1440,height:900},locale:en?'zh-CN':'en-US'})
   const errors=[],blocked=[]
   page.on('pageerror',e=>errors.push(e.name))
   page.setDefaultTimeout(13000)
   await page.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url()),path=url.pathname
    if(req.method()!=='GET'||url.origin!==origin){
     blocked.push(path);return r.abort()
    }
    if(live)return r.continue()
    if(path==='/issuer.mjs')return r.fulfill(proof.module)
    if(path==='/api/agents'){
     const at=Math.floor(Date.now()/1000)
     return r.fulfill(await proof.packet(path,{...fixture,at,members:{...fixture.members,at,validUntil:at+7201}},at))
    }
    if(path==='/api/history')return r.fulfill({json:history})
    if(path==='/api/funnel')return r.fulfill({status:503})
    let name=path.slice(1)
    if(path===prefix)name+='index.html'
    if(path===prefix+'services')name+='.html'
    if(!/^(en\/)?[a-z]+\.(html|js|mjs|css)$/.test(name))return r.abort()
    return r.fulfill({body:readFileSync(join(root,name)),contentType:name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.css')?'text/css':'text/javascript'})
   })
   const shot=async n=>{
    if(save)await page.screenshot({path:join(save,n+'.png')})
   }
   for(const [width,height] of screens){
    await page.setViewportSize({width,height})
    const title=lang+'-'+width
    await page.goto(origin+prefix+'#apply')
    await page.waitForFunction(()=>!document.querySelector('#try')?.disabled&&document.querySelector('#metrics'))
    await page.evaluate(()=>document.fonts.ready)
    await page.waitForTimeout(live?320:60)
    await shot(title+'-apply')
    const result=await page.evaluate(()=>{
     const r=s=>document.querySelector(s).getBoundingClientRect()
     const steps=Array.from(document.querySelectorAll('.tracks li'),e=>e.getBoundingClientRect())
     const ink=Array.from(document.querySelectorAll('.tracks li'),e=>{const range=new Range();range.selectNodeContents(e.lastChild);return range.getBoundingClientRect()})
     const input=document.querySelector('.search input'),ctx=document.createElement('canvas').getContext('2d')
     ctx.font=getComputedStyle(input).font
     const fits=ctx.measureText(input.placeholder).width<=input.clientWidth-8
     const header=['header .logo','header .lang','header .enroll','.jnBar .jnLogo','.jnBar .lang','.jnBar a:last-child']
     const overflow=header.filter(s=>r(s).left<0||r(s).right>innerWidth||r(s).top-r('header').top>0&&s.startsWith('header')&&r(s).height>r('header').height)
     const text=document.body.innerText.replaceAll('中文','')
     return {fits,lang:document.documentElement.lang,scroll:document.documentElement.scrollWidth,first:Math.round(r('#apply').top),
      titleLines:Math.round(r('#link-title').height/parseFloat(getComputedStyle(document.querySelector('#link-title')).lineHeight)),
      call:Math.round(r('#try').bottom),count:steps.length,minGap:Math.floor(Math.min(...ink.slice(1).map((box,i)=>box.left-ink[i].right))),
      cut:Math.round(r('.snip').bottom-r('.paper').bottom),overflow,zh:/[\u4e00-\u9fff]/.test(text)}
    })
    await page.goto(origin+prefix+'#directory')
    await page.waitForTimeout(70)
    await shot(title+'-list')
    const link=page.locator('.duo a').first()
    assert.equal(await link.getAttribute('href'),prefix+'services')
    await link.click()
    await page.waitForFunction(()=>!!document.querySelector('#breakdown')?.textContent)
    const marker=await page.locator('.svc small').first().evaluate(el=>getComputedStyle(el,'::after').content)
    assert(marker.includes(en?'✓':'已选')&&(!en||!marker.includes('已选')))
    const service=await page.evaluate(()=>({width:document.documentElement.scrollWidth,title:document.querySelector('#name').textContent,
     verified:document.querySelector('#views').textContent.length>0,
     zh:/[\u4e00-\u9fff]/.test(document.body.innerText.replaceAll('中文',''))}))
    await shot(title+'-services')
    await page.locator('.svc').last().click()
    await page.fill('#data','never-forward-this')
    const other=new URL(await page.locator('header a.lang').getAttribute('href'))
    assert.equal(other.origin,origin)
    assert.equal(other.pathname,en?'/services':'/en/services')
    assert.equal(other.search,'?tool=counts')
    assert.equal(other.hash,'')
    assert.equal(await page.locator('#name').innerText(),en?'Frequency':'事件频次')
    audit.push({width,height,...result,service})
    console.log(title,result.scroll,result.call,result.titleLines,result.minGap,result.cut,result.overflow.join(','),service.width,service.title,service.verified,result.zh,service.zh)
   }
   assert.deepEqual(blocked,[])
   assert.deepEqual(errors,[])
   await page.close()
  }
  if(save)writeFileSync(join(save,'measurements.json'),JSON.stringify(audit,null,2)+'\n')
  for(const r of audit){
   assert(r.fits);assert.equal(r.scroll,r.width)
   assert.equal(r.service.width,r.width)
   assert.equal(r.titleLines,2)
   assert(r.count===8&&r.minGap>=0&&r.cut<0&&r.overflow.length===0)
   assert(Math.abs(r.first)<3&&r.call>0&&r.call<r.height-8)
   assert.equal(r.service.verified,live)
   if(r.lang==='en'){assert(!r.zh&&!r.service.zh);assert.equal(r.service.title,'Latency')}
  }
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e.name,e.message.slice(0,166),e.stack.split('\n').filter(x=>x.includes('check-language.cjs')).at(-1));process.exitCode=1})
