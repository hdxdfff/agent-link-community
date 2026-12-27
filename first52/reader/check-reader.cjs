// Offline acceptance of a built HTML file, using the public sample by default.
// Optional fixture directory contains only project test exports. No upload or server.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url')
const {createHash}=require('node:crypto')
const html=path.resolve(process.argv[2]),source=pathToFileURL(html).href
const capture=process.env.CAPTURE_DIR,fixture=process.env.RECEIPT_FIXTURES
const route=process.env.READER_BROWSER
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
const demo=read(path.join(__dirname,'..','example.json'))
const A=fixture?read(path.join(fixture,'counts.json')):demo
const B=fixture?read(path.join(fixture,'unique.json')):null
const C=fixture?read(path.join(fixture,'latency.json')):null
const x=fixture?read(path.join(fixture,'receipt.json')):demo.input.proof
const y=fixture?read(path.join(fixture,'exchange.json')):null
if(fixture){
 assert.deepEqual(x,A.input.proof)
 assert.deepEqual(y,B.input.proof)
 assert.deepEqual(y,C.input.proof)
 assert.notEqual(x.receipt.sig,y.receipt.sig)
}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const ref=m=>sha('AgentLink/Federation/3.7\n'+JSON.stringify(m.p,Object.keys(m.p).sort()))
const blob=(value,i=0)=>({name:'private-name-'+i+'.json',mimeType:'application/json',
 buffer:Buffer.isBuffer(value)?value:Buffer.from(JSON.stringify(value))})
const widths=[320,360,390,430,600,768,900,901,1024,1120,1280,1440]
if(capture)fs.mkdirSync(capture,{recursive:true})
const shot=(p,id)=>capture?p.screenshot({path:path.join(capture,id+'.png'),animations:'disabled',fullPage:true}):null
async function main(){
 const br=await chromium.launch(route?{executablePath:route}:{})
 const metrics=[],blocked=[],errors=[]
 try{
 for(const lang of ['en','zh']){
  const p=await br.newPage({locale:lang==='zh'?'zh-CN':'en-US',offline:true,acceptDownloads:false,
   serviceWorkers:'block',reducedMotion:'reduce',viewport:{width:1440,height:900}})
  p.setDefaultTimeout(5500)
  p.on('pageerror',e=>errors.push(e.name))
  p.on('console',e=>{if(e.type()==='error')errors.push(e.type())})
  p.on('request',r=>{if(r.url()!==source)blocked.push(new URL(r.url()).protocol)})
  p.on('websocket',()=>blocked.push('socket'))
  await p.route(/^https?:/,r=>{blocked.push('http');return r.abort()})
  await p.goto(source)
  await p.waitForSelector('#pick')
  const state=async scope=>{
   await p.waitForSelector('#result[data-scope="'+scope+'"]')
   assert.equal(await p.locator('#files').evaluate(f=>f.files.length),0)
   assert.doesNotMatch(await p.locator('body').innerText(),/private-name-|private-content|delivered|<img|\balert\(/i)
  }
  const pick=async (selector,...docs)=>{
   const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.locator(selector).press('Enter')])
   assert.ok(chooser.isMultiple());await chooser.setFiles(docs.map(blob))
  }
  const clear=async()=>{
   await p.locator('#clear').press('Enter')
   assert.ok(await p.locator('#home').isVisible())
   assert.equal(await p.locator('#trail').textContent(),'')
  }
  const drop=async docs=>p.evaluate(records=>{
   const transfer=new DataTransfer()
   for(const data of records)transfer.items.add(new File([JSON.stringify(data)],'renamed.json',{type:'application/json'}))
   for(const name of ['dragenter','dragover','drop'])document.dispatchEvent(
    new DragEvent(name,{dataTransfer:transfer,bubbles:true,cancelable:true}))
   if(!document.querySelector('#drop').hidden)throw Error('stuck drop overlay')
  },docs)
  const fit=async()=>p.evaluate(()=>{
   const h1=document.querySelector('h1')
   const open=[...document.querySelectorAll('button,main h1,main h2,p,.slip code,summary,.ticket,.brand,nav')].filter(e=>e.getClientRects().length)
   return {lines:Math.round(h1.clientHeight/parseFloat(getComputedStyle(h1).lineHeight)),
    overflow:open.filter(e=>{const b=e.getBoundingClientRect();return b.left< -1||b.right>innerWidth+1}).map(e=>e.id||e.tagName),
    width:document.documentElement.scrollWidth,bottom:Math.round(document.querySelector('#pick').getBoundingClientRect().bottom)}
  })
  const size=width=>p.setViewportSize({width,height:width>900?900:width===320?720:844})
  for(const width of widths){
   await size(width)
   const v=await fit();metrics.push({lang,width,...v})
   assert.deepEqual(v.overflow,[],lang+width+' overflow '+v.overflow)
   assert.equal(v.width,width)
   assert.equal(v.lines,2,lang+width+' headline')
   assert.ok(v.bottom<700)
   if([1440,390,320].includes(width))await shot(p,lang+width+'-entry')
  }
  await p.locator('#about').press('Enter')
  await p.waitForSelector('dialog[open]')
  await p.keyboard.press('Escape')
  await p.locator('#demo').press('Enter')
  await state('paired')
  assert.equal(await p.locator('#result').getAttribute('data-tone'),'demo')
  await shot(p,lang+'-example')
  await clear()
  await pick('#pictures',demo.input.proof)
  await state('exchange')
  assert.equal(await p.locator('#result').getAttribute('data-tone'),'demo')
  await clear()
  if(fixture){
   const local=path.resolve(fixture,'receipt.json')
   const [file]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#pick').click()])
   await file.setFiles(local)
  }else await pick('#pick',x)
  await state('exchange')
  assert.match(await p.locator('#tag').innerText(),fixture?/8/:/示例|EXAMPLE/i)
  await pick('#next',x)
  await state('error')
  assert.equal(await p.locator('.slip').count(),0)
  if(fixture){
   const local=path.resolve(fixture,'counts.json')
   const [file]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#next').click()])
   await file.setFiles(local)
  }else await pick('#next',A)
  await state('paired')
  const ids=[ref(x.receipt),ref(x.receipt)]
  assert.deepEqual(await p.locator('.exchangeId').allTextContents(),ids)
  if(fixture)assert.match(await p.locator('#tag').innerText(),/^10 /)
  await shot(p,lang+'-matched')
  await p.locator('summary').last().press('Enter')
  assert.equal(await p.locator('.serviceId').textContent(),ref(A.response.answer))
  for(const width of widths){
   await size(width)
   const v=await fit()
   assert.deepEqual(v.overflow,[],lang+width+' detail overflow '+v.overflow)
   assert.equal(v.width,width)
  }
  await p.locator('#lang').press('Enter')
  assert.deepEqual(await p.locator('.exchangeId').allTextContents(),ids)
  await p.locator('#lang').press('Enter')
  await clear()
  await drop([A]);await state('service')
  await drop([x]);await state('paired')
  await clear()
  await pick('#pick',A,x);await state('paired')
  await clear()
  const edited=structuredClone(A)
  edited.input.text='<img src=x onerror=alert(1)>private-content'
  const altered=structuredClone(x)
  altered.f.sig='Z'+altered.f.sig
  for(const items of [[edited],[altered],[Buffer.from('{"q":null,'+JSON.stringify(x).slice(1))],
    [Buffer.from([0xff])],[Buffer.alloc(0)],[Buffer.alloc(32769)],[x,x,A],[A,A]]){
   await pick('#pick',...items);await state('error')
   assert.equal(await p.locator('.slip').count(),0)
   assert.equal(await p.locator('#result').getAttribute('data-tone'),'stop')
   await clear()
  }
  if(fixture){
   for(const [target,partner] of [['#next',A],['#back',y]]){
    await drop([x,B]);await state('mismatch')
    assert.equal(await p.locator('#result').getAttribute('data-tone'),'stop')
    assert.deepEqual(await p.locator('.exchangeId').allTextContents(),[ref(x.receipt),ref(y.receipt)])
    await shot(p,lang+'-mismatch')
    await pick(target,partner);await state('paired')
    const expected=target==='#next'?ref(x.receipt):ref(y.receipt)
    assert.deepEqual(await p.locator('.exchangeId').allTextContents(),[expected,expected])
    await clear()
   }
   await drop([C,y]);await state('paired')
   assert.equal(await p.locator('.serviceId').textContent(),ref(C.response.answer))
   await clear()
  }
  // A slow local read cannot put back a verdict after reset or a newer check.
  await p.evaluate(()=>{
   const read=File.prototype.arrayBuffer
   File.prototype.arrayBuffer=function(){
    File.prototype.arrayBuffer=read
    return new Promise(resolve=>{window.finishRead=()=>resolve(read.call(this))})
   }
  })
  await drop([x]);await state('checking')
  await clear()
  await drop([edited]);await state('error')
  await p.evaluate(async()=>{await window.finishRead();delete window.finishRead})
  await p.waitForTimeout(100)
  await state('error')
  await clear()
  assert.deepEqual(await p.evaluate(async()=>[localStorage.length,sessionStorage.length,(await indexedDB.databases()).length]),[0,0,0])
  await p.close()
 }
 assert.deepEqual(blocked,[])
 assert.deepEqual(errors,[])
 const report={sha256:sha(fs.readFileSync(html)),platform:process.platform,browser:br.version(),at:new Date().toISOString(),
  screens:metrics.length,expandedScreens:metrics.length,imports:fixture?['counts','unique','latency']:['public example'],
  separateExports:Boolean(fixture),recoveredMismatch:fixture?['service','exchange']:[],blocked,errors,offline:true,metrics}
 if(capture)fs.writeFileSync(path.join(capture,'report.json'),JSON.stringify(report,null,2)+'\n')
 delete report.metrics
 console.log(JSON.stringify(report))
 }finally{await br.close()}
}
main().catch(e=>{console.error(e.name,e.message.slice(0,125),e.stack.split('\n').filter(s=>s.includes('check-reader')).at(-1));process.exitCode=1})
