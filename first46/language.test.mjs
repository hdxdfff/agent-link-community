import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'

const read=name=>readFileSync(new URL('./public/'+name,import.meta.url),'utf8')
function structure(html){
 // Only visible copy, locale-specific paths and accessibility labels may differ.
 return [...html.matchAll(/<[^>]+>/g)].map(m=>m[0]
  .replace(/ (?:aria-label|placeholder|lang|hreflang)="[^"]*"/g,'')
  // Only the section fragment differs. starter.test.mjs pins both full URLs.
  .replace(/(id="sdkLink" href="[^"#]+\/first52\/START\.md)#english"/,'$1#中文"')
  .replace(/href="\/en\//g,'href="/'))
}

for(const name of ['index.html','services.html']){
 test(name+' keeps identifiers, controls, order, links and security attributes across languages',()=>{
  const zh=read(name),en=read('en/'+name)
  assert.match(zh,/<html lang="zh-CN">/)
  assert.match(en,/<html lang="en">/)
  assert.deepEqual(structure(en),structure(zh))
  for(const page of [zh,en]){
   const ids=[...page.matchAll(/ id="([^"]+)"/g)].map(row=>row[1])
   assert.equal(new Set(ids).size,ids.length)
   const switches=[...page.matchAll(/<a class="lang" [^>]+>/g)]
   assert.equal(switches.length,name==='index.html'?2:1)
   for(const row of switches){
    assert.match(row[0],/target="_blank" rel="noopener noreferrer"/)
    assert.match(row[0],page===zh?/href="\/en\//:/href="\/(services|#apply)?"/)
   }
   assert.doesNotMatch(page,/<script[^>]+src="https?:/)
  }
  assert.doesNotMatch(en.replaceAll(/<a class="lang" [^>]+>中文<\/a>/g,''),/[\u4e00-\u9fff]/)
 })
}

test('language is presentation only and the service order is shared',()=>{
 for(const name of ['trial.js','listing.mjs','tools.mjs','activation.mjs']){
  assert.doesNotMatch(read(name),/locale\.mjs|document\.documentElement\.lang|navigator\.language/)
 }
 for(const prefix of ['','en/']){
  assert.equal((read(prefix+'index.html').match(/<li>/g)||[]).length,8)
  const services=[...read(prefix+'services.html').matchAll(/<small>0[123].*?([A-Z]+)<\/small>/g)]
  assert.deepEqual(services.map(m=>m[1]),['LATENCY','DISTINCT','FREQUENCY'])
 }
})
