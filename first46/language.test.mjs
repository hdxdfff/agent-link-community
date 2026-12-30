import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {compute,services} from './public/tools.mjs'

const read=name=>readFileSync(new URL('./public/'+name,import.meta.url),'utf8')

test('the bilingual sample separates nearest-rank P95 and peak, including before JS loads',()=>{
 const sample=services.find(s=>s.id==='latency').sample
 for(const page of ['services.html','en/services.html']){
  assert.equal(read(page).match(/<textarea\b[^>]*>([^<]*)<\/textarea>/)[1],sample)
 }
 assert.deepEqual(JSON.parse(compute('latency',sample)),{samples:21,medianMs:136,p95Ms:231,maxMs:940})
 // Older receipts must still reproduce the original ten inputs.
 assert.deepEqual(JSON.parse(compute('latency','142 97 183 136 89 105 98 940 201 136')),
  {samples:10,medianMs:136,p95Ms:940,maxMs:940})
})
test('the receipt key and immutable published source are revised together',()=>{
 const digest=createHash('sha256').update(read('issuer.mjs').replaceAll('\r\n','\n')).digest('hex')
 assert.equal(digest,'ae2aa552ead3c2d6a5f8d59ec438a70ca60aecf0889fdc6674ae196a91765e6d')
 assert.ok(read('desk.js').includes('https://github.com/hdxdfff/agent-link-community/blob/509f8225fad723159eeaaf670312b1e6cae048e5/first46/public/issuer.mjs'))
})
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
