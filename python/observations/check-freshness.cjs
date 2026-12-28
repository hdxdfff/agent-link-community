'use strict'
// Browser regression for a local synthetic fixture. Only the two DOM adapters
// passed to mount() are instrumented. Nothing is installed in a user profile.
const fs=require('node:fs/promises')
const path=require('node:path')
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {compare,mount}=require('./reference.cjs')
const {hash,oracle,originalPairs,score}=require('./freshness.cjs')
const pinned={
  'reference.cjs':'8d78fdfa08bcb684d300bc2d69e760137952a1c0e5c2fc1bca8e335ccd74b4ff',
  'check-reference.cjs':'74b9a784516ff54a9098adc1008e5c6a2e042a7ff8e3fee448d7ea4cd09000c3',
  'reference-browser.json':'2a431cdc7b0c2fb151d3c380f5fd8e31ba81e3d30b5f5bac13e407dd198b7210'
}

// This function runs in Chromium. Keep the actual Blob and anchor alive until
// explicitly released. Keep click IDs out of both the file name and bytes.
function instrument(install){
  const button=document.querySelector('button')
  const captures=[]
  let active=null
  const requireState=ok=>{if(!ok)throw new Error('unexpected browser event')}
  button.addEventListener('click',e=>{
    requireState(e.isTrusted && active===null)
    const id=crypto.getRandomValues(new Uint8Array(16))
    active={ticket:Array.from(id,b=>b.toString(16).padStart(2,'0')).join('')}
    captures.push(active)
  },true)
  const dom={
    querySelector:q=>document.querySelector(q),
    createElement(tag){
      requireState(tag==='a' && active!==null)
      const el=document.createElement(tag)
      const click=el.click.bind(el)
      el.click=()=>{
        requireState(active?.href===el.href && !active.release)
        active.release=click
        active=null
      }
      return el
    }
  }
  const urls={
    createObjectURL(blob){
      requireState(active!==null && !active.href && blob instanceof Blob)
      active.blob=blob
      active.href=URL.createObjectURL(blob)
      return active.href
    },
    revokeObjectURL(href){
      const capture=captures.find(c=>c.href===href)
      requireState(capture && !capture.revokeRequested)
      capture.revokeRequested=true
    }
  }
  install(dom,urls)
  window.probe={
    async capture(index){
      const c=captures[index]
      requireState(c && c.release && !c.sent && captures.length===index+1 && active===null)
      return {ticket:c.ticket,href:c.href,text:await c.blob.text()}
    },
    release(index){
      const c=captures[index]
      requireState(c && c.release && !c.sent && captures.length===3)
      c.sent=true
      c.release()
    },
    finish(){
      for(const c of captures){
        requireState(c.sent && c.revokeRequested)
        URL.revokeObjectURL(c.href)
      }
      return captures.length
    }
  }
}

async function exercise(browser,template,order){
  const context=await browser.newContext({offline:true,acceptDownloads:true,serviceWorkers:'block'})
  try{
    const page=await context.newPage()
    const errors=[],events=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('download',file=>events.push(file))
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('external request')})
    await page.setContent(template)
    // Inject local adapters lexically. The pinned mount() code and its
    // synchronous creation of a JSON Blob run unedited.
    const source='('+instrument.toString()+')(function(document,URL){('+mount.toString()+')('+compare.toString()+')})'
    await page.addScriptTag({content:source})
    const table=await page.locator('table').elementHandle()
    const clicks=[],downloads=[]
    for(const [i,reference] of [0,null,0].entries()){
      if(i)await page.selectOption('select',reference===null?'absent':'0')
      assert.ok(await table.evaluate(el=>el===document.querySelector('table')))
      const rows=await page.locator('tbody tr').allInnerTexts()
      assert.deepEqual(rows,oracle(reference).rows)
      await page.getByRole('button',{name:'Export'}).click()
      const c=await page.evaluate(index=>window.probe.capture(index),i)
      assert.match(c.href,/^blob:/)
      clicks.push({name:'ABC'[i],reference,ticket:c.ticket,handle:hash(c.href),rows,
        bytes:hash(c.text),length:Buffer.byteLength(c.text)})
    }
    assert.equal(events.length,0)
    for(const [i,name] of [...order].entries()){
      // Pacing is only to keep the browser's automatic-download limit out
      // of this experiment. Freshness never consults elapsed time.
      if(i)await new Promise(resolve=>setTimeout(resolve,1250))
      assert.deepEqual(await page.locator('tbody tr').allInnerTexts(),oracle(0).rows)
      const [file]=await Promise.all([page.waitForEvent('download',{timeout:8000}),
        page.evaluate(index=>window.probe.release(index),'ABC'.indexOf(name))])
      // Arrival identity comes from Chromium, not from the release index.
      const bytes=await fs.readFile(await file.path())
      const entry={filename:file.suggestedFilename(),handle:hash(file.url()),bytes:hash(bytes),length:bytes.length}
      downloads.push(entry)
      await file.delete()
    }
    assert.equal(await page.evaluate(()=>window.probe.finish()),3)
    assert.equal(events.length,3)
    assert.deepEqual(errors,[])
    const run={order,clicks,downloads}
    return {...run,results:score(run)}
  }finally{await context.close()}
}

async function main(){
  const files={}
  for(const [file,h] of Object.entries(pinned)){
    files[file]=await fs.readFile(path.join(__dirname,file),'utf8')
    assert.equal(hash(files[file]),h)
  }
  const pairs=originalPairs(JSON.parse(files['reference-browser.json']))
  assert.equal(pairs.length,15)
  const template=files['check-reference.cjs'].split('const template='+String.fromCharCode(96))[1].split(String.fromCharCode(96))[0]
  const browser=await chromium.launch({headless:true})
  try{
    const runs=[]
    for(const order of ['CBA','ABC','ACB','BAC','BCA','CAB']){
      runs.push(await exercise(browser,template,order))
    }
    assert.equal(new Set(runs.flatMap(run=>run.clicks.map(c=>c.ticket))).size,18)
    assert.equal(new Set(runs.flatMap(run=>run.clicks.map(c=>c.handle))).size,18)
    const record={format:'AgentLink/ExportTiming/1',synthetic:true,offline:true,pinned,pairs,
      node:process.version,playwright:require('playwright/package.json').version,chromium:browser.version(),runs}
    console.log(JSON.stringify(record,null,2))
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
