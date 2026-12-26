// Run explicitly with Playwright and an installed Chromium. The browser is offline.
'use strict'
const fs=require('node:fs/promises')
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const {compare,mount}=require('./reference.cjs')

const cases={
  '0':[0,'unequal','unequal','equal'],
  absent:[null,'unknown','unknown','unknown'],
  '2':[2,'equal','unknown','unknown'],
  '3':[3,'unequal','unknown','unknown']
}
const sequence=['0','absent','2','0','2','absent','0','3','absent','3','2','3','0']
const template=`<!doctype html><meta charset="utf-8">
<label>Reference <select><option>0</option><option value="absent">Unavailable</option><option>2</option><option>3</option></select></label>
<table><thead><tr><th>Copy</th><th>Seen zone</th><th>Seen wing</th><th>Reference</th><th>Total</th><th>Zone</th><th>Wing</th></tr></thead><tbody></tbody></table>
<button>Export</button>`

async function main() {
  const browser=await chromium.launch({headless:true})
  try {
    const context=await browser.newContext({offline:true,acceptDownloads:true,serviceWorkers:'block'})
    const p=await context.newPage()
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    await p.setContent(template)
    await p.addScriptTag({content:'('+mount.toString()+')('+compare.toString()+')'})
    const log=[],pairs=new Set()
    const table=await p.locator('table').elementHandle()
    for(const [i,key] of sequence.entries()){
      if(i) {
        // Exercise explicit, separate export actions at a human pace.
        await new Promise(done=>setTimeout(done,1250))
        await p.selectOption('select',key)
        pairs.add(sequence[i-1]+'>'+key)
      }
      const [referenceTotal,total,zone,wing]=cases[key]
      const label=key==='absent'?'unavailable':'confirmed '+key
      assert.ok(await table.evaluate(el=>el===document.querySelector('table')))
      const actual=await p.locator('tbody tr').allInnerTexts()
      assert.deepEqual(actual,[1,2].map(n=>[n,2,0,label,total,zone,wing].join('\t')))
      const [file]=await Promise.all([p.waitForEvent('download',{timeout:5000}),p.getByRole('button',{name:'Export'}).click()])
      assert.equal(file.suggestedFilename(),'comparison.json')
      const record=JSON.parse(await fs.readFile(await file.path(),'utf8'))
      await file.delete()
      // An independent oracle for each surface catches consistent, stale mistakes in both.
      assert.deepEqual(record,[1,2].map(()=>({observed:{zone:2,wing:0},referenceTotal,total,zone,wing})))
      log.push({from:i?sequence[i-1]:null,to:key,rows:actual,download:record})
    }
    assert.equal(pairs.size,12)
    assert.deepEqual(errors,[])
    await context.close()
    console.log(JSON.stringify({fixtureOnly:true,offline:true,node:process.version,
      playwright:require('playwright/package.json').version,chromium:browser.version(),
      transitions:pairs.size,snapshots:log.length,log},null,2))
  } finally {await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
