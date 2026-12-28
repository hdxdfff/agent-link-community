import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync,mkdtempSync,writeFileSync,linkSync,unlinkSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'

const dir=dirname(fileURLToPath(import.meta.url))
const program=resolve(dir,'receipt_index.mjs')
const samples=resolve(dir,existsSync(resolve(dir,'request-cases'))?'request-cases':'../../request-cases')
const [code,a,s,d]=['code.txt','accept.json','stop.json','dispute.json'].map(k=>resolve(samples,k))
const anchor=readFileSync(code,'utf8').trim()
function run(args,ok=true){
 const p=spawnSync(process.execPath,[program,...args],{timeout:15000,encoding:'utf8'})
 assert.equal(p.status,ok?0:1)
 for(const privateValue of [anchor,samples,'AL49:','"key":','"sig":','"signed_payload_refs":','"signed_call_ref":'])
  assert.ok(!(p.stdout+p.stderr).includes(privateValue))
 if(!ok){
  assert.equal(p.stdout,'')
  assert.equal(p.stderr.trim(),'No index. Provide the saved code file and one or two matching original exports.')
  return
 }
 assert.equal(p.stderr,'')
 const q=JSON.parse(p.stdout)
 for(const key of ['terminalOrder','costStopped','executionStopped','independentOperators']) assert.equal(q[key],null)
 assert.equal(q.authorization,'none')
 assert.equal(q.inferenceChecked,false)
 assert.equal(q.historyOnly,true)
 assert.equal(q.signaturesVerified,true)
 assert.equal(q.codeMatched,true)
 return q
}
function temp(t){
 const path=mkdtempSync(resolve(tmpdir(),'al-ref-'))
 t.after(()=>rmSync(path,{recursive:true,force:true}))
 return path
}

test('a reversed pair has the same index and leaves precedence open',()=>{
 for(const receipt of [a,d]){
  const x=run([code,s,receipt])
  assert.deepEqual(x,run([code,receipt,s]))
  assert.equal(x.state,'review_required')
  assert.equal(x.outcome,'conflict')
  assert.equal(x.signatures,7)
  assert.equal(x.distinctRecords,2)
  assert.equal(x.verified,false)
  assert.equal(x.signedCallIncluded,true)
 }
})
test('a different signed decision changes the optional index while both cases require review',()=>{
 const x=run([code,s,a]),y=run([code,s,d])
 assert.equal(x.referenceViewSha256,'8e9ebbf6b8d10be1edd2109ec955eb332d9bcb744f91318d9cbf9700b3943fb8')
 assert.equal(y.referenceViewSha256,'3334d9976e72562f6f4625a984cc1e7478d6d395efe73da8ae4fe12a5038ef3a')
 assert.deepEqual(x.observations,['caller_accepted','provider_saw_stop'])
 assert.deepEqual(y.observations,['caller_disputed','provider_saw_stop'])
 assert.deepEqual({...x,observations:[],referenceViewSha256:null},{...y,observations:[],referenceViewSha256:null})
})
test('the job field in a stop does not attest to having seen the signed call',()=>{
 const x=run([code,s])
 assert.equal(x.signedCallIncluded,false)
 assert.equal(x.signatures,3)
 assert.equal(x.referenceViewSha256,'0bf3f9700fbb623c7ae5ad9b9e3aec9fdd8c9abedee9f663785bf2d1d9a79f4a')
 assert.deepEqual(x,run([code,s,s]))
})
test('duplicates and equivalent serialization are idempotent',t=>{
 const file=resolve(temp(t),'reordered.json')
 const doc=JSON.parse(readFileSync(a))
 writeFileSync(file,JSON.stringify(Object.fromEntries(Object.entries(doc).reverse()),null,2))
 const sample=run([code,a])
 assert.deepEqual(sample,run([code,file,a]))
 assert.equal(sample.distinctRecords,1)
 assert.equal(sample.signatures,5)
})
test('caller dispute and acceptance share four signed references',()=>{
 const x=run([code,a,d])
 assert.equal(x.signatures,6)
 assert.equal(x.state,'review_required')
 assert.deepEqual(x.observations,['caller_accepted','caller_disputed'])
})
test('no result when a signature changes in either position',t=>{
 const file=resolve(temp(t),'changed.json')
 const doc=JSON.parse(readFileSync(s))
 const sig=doc.noticed.sig
 doc.noticed.sig=(sig[0]==='A'?'B':'A')+sig.slice(1)
 writeFileSync(file,JSON.stringify(doc))
 for(const pair of [[file],[file,a],[a,file]])run([code,...pair],false)
})
test('anchor must be independent, exact and bounded',t=>{
 const tmp=resolve(temp(t),'saved.txt')
 for(const text of [anchor+'\n\n',anchor.toUpperCase(),anchor+'\n'+anchor,'0'.repeat(64),'',anchor+' ']){
  writeFileSync(tmp,text)
  run([tmp,a,s],false)
 }
 writeFileSync(tmp,'\ufeff'+anchor+'\r\n')
 assert.deepEqual(run([tmp,a,s]),run([code,s,a]))
 run([code],false)
 run([code,s,a,d],false)
})
test('reject links, multiple names and a non-regular file',t=>{
 const folder=temp(t)
 const file=resolve(folder,'single.json'),copy=resolve(folder,'link.json')
 writeFileSync(file,readFileSync(a))
 linkSync(file,copy)
 run([code,file],false)
 run([code,copy],false)
 unlinkSync(copy)
 assert.equal(run([code,file]).outcome,'caller_accepted')
 run([code,folder],false)
})
