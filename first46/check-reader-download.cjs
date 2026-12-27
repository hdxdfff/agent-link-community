// Public path checks are opt-in. Only read asset routes. Use the local Worker in other runs.
const fs=require('node:fs'),path=require('node:path')
const {createHash}=require('node:crypto')
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const live=process.argv.includes('--live')
const name='AgentLink-Reader-1.0.0.html'
const hash=b=>createHash('sha256').update(b).digest('hex')
const dest=process.env.CAPTURE_DIR
const expected=hash(fs.readFileSync(path.join(__dirname,'public/get-reader.html')))
async function run(origin){
 const url=origin+'/get-reader'
 const headers={}
 for(const method of ['GET','HEAD']){
  const res=await fetch(url,{method,redirect:'error',signal:AbortSignal.timeout(18000)})
  assert.equal(res.status,200)
  const disposition=res.headers.get('content-disposition')
  headers[method]=disposition
  assert.equal(disposition,'attachment; filename="'+name+'"')
  assert.equal(res.headers.get('x-content-type-options'),'nosniff')
  assert.equal(res.headers.get('referrer-policy'),'no-referrer')
  assert.ok(res.headers.get('content-security-policy').includes("default-src 'none'"))
  if(method==='GET')assert.equal(hash(Buffer.from(await res.arrayBuffer())),expected)
 }
 const browser=await chromium.launch(),records=[],other=[]
 try{
  for(const [entry,width] of [['/#apply',390],['/services',1440],['/en/#apply',1440],['/en/services',390]]){
   const page=await browser.newPage({acceptDownloads:true,viewport:{width,height:900},serviceWorkers:'block'})
   page.setDefaultTimeout(15500)
   await page.route('**/*',r=>{
    const req=r.request(),u=new URL(req.url())
    if(req.method()!=='GET'||u.origin!==origin){other.push(req.method());return r.abort()}
    if(u.pathname.startsWith('/api/'))return r.fulfill({status:503,body:'{}'})
    return r.continue()
   })
   await page.goto(origin+entry,{waitUntil:'domcontentloaded'})
   const link=page.locator('a.getReader:visible')
   assert.equal(await link.count(),1)
   const [f]=await Promise.all([page.waitForEvent('download'),link.click()])
   assert.equal(f.suggestedFilename(),name)
   assert.equal(f.url(),url)
   assert.equal(await f.failure(),null)
   const sha256=hash(fs.readFileSync(await f.path()))
   assert.equal(sha256,expected)
   assert.equal(new URL(page.url()).pathname,entry.split('#')[0])
   if(dest&&records.length===0)await f.saveAs(path.join(dest,name))
   records.push({entry,width,sha256})
   await page.close()
  }
 }finally{await browser.close()}
 assert.deepEqual(other,[])
 const report={at:new Date().toISOString(),live,headers,records,other}
 if(dest)fs.writeFileSync(path.join(dest,'download.json'),JSON.stringify(report,null,2)+'\n')
 console.log(JSON.stringify(report))
}
async function main(){
 if(dest)fs.mkdirSync(dest,{recursive:true})
 if(live)return run('https://agent-link-first.agentlink-lab.workers.dev')
 const {unstable_dev}=require('wrangler')
 const server=await unstable_dev(path.join(__dirname,'worker.mjs'),{
  config:path.join(__dirname,'wrangler.jsonc'),local:true,ip:'127.0.0.1',port:0,logLevel:'error',
  experimental:{disableExperimentalWarning:true,disableDevRegistry:true}
 })
 try{await run('http://127.0.0.1:'+server.port)}finally{await server.stop()}
}
main().catch(e=>{console.error(e.name,(e.code||''),e.message.slice(0,124),e.stack?.split('\n').filter(s=>s.includes('check-reader')).at(-1));process.exitCode=1})
