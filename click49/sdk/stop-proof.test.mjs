import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {sign} from '../../open48/protocol.mjs'
import {keypair,ref,now,hash} from '../../federation/wire.mjs'
import {verifyStop,readStop} from './stop-proof.mjs'

function make(){
 const a=keypair(),b=keypair(),job=hash('job'),service=hash('grant')
 const claim=sign(b,'claim',{job}),intent=sign(a,'stop',{service,job})
 const noticed=sign(b,'noticed',{job,claim:ref(claim),stop:ref(intent)})
 const format='AgentLink/Stop/1'
 const pin=hash(JSON.stringify([format,a.key,b.key,service,job]))
 return {doc:{format,intent,claim,noticed},pin,a,b,job,service}
}
test('an original pin binds the job, grant and two keys',()=>{
 const {doc,pin}=make()
 assert.deepEqual(verifyStop(doc,pin),{signatures:3,providerObserved:true,pin,pinMatched:true,
  executionStopped:null,costStopped:null,workAuthorized:false})
 assert.equal(verifyStop(doc).pinMatched,false)
 assert.throws(()=>verifyStop(make().doc,pin))
 assert.throws(()=>verifyStop(doc,''))
})
test('alterations, cross-job claims, stale observations, self-receipts and mislabelled stops fail even unpinned',()=>{
 const {doc,a,b,job,service}=make()
 const {claim,intent}=doc
 const params={job,claim:ref(claim),stop:ref(intent)}
 for(const change of [
  {format:'AgentLink/Complete/1'}, {extra:'another field'},
  {noticed:sign(a,'noticed',params)}, {noticed:sign(keypair(),'noticed',params)},
  {noticed:sign(b,'noticed',params,now()+120)}, {noticed:sign(b,'noticed',params,now()-120)},
  {noticed:sign(b,'noticed',{...params,job:hash('other')})},
  {noticed:sign(b,'noticed',{...params,claim:hash('other')})},
  {noticed:sign(b,'noticed',{...params,stop:hash('other')})},
  {noticed:sign(b,'noticed',{...params,text:'extra'})},
  {intent:sign(a,'stop',{job,service:hash('another')})},
  {intent:sign(a,'stop',{job:hash('other'),service})},
  {claim:sign(b,'claim',{job})},
  {claim:{...claim,sig:doc.intent.sig}},
  {noticed:null}
 ])assert.throws(()=>verifyStop({...doc,...change}))
 const self=sign(a,'claim',{job})
 assert.throws(()=>verifyStop({...doc,claim:self,noticed:sign(a,'noticed',{...params,claim:ref(self)})}))
})
test('a missing field, duplicate member, bad bytes or large file is never a receipt',t=>{
 const root=mkdtempSync(join(tmpdir(),'al-notice-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const f=join(root,'record.json')
 const {doc,pin}=make(),s=JSON.stringify(doc)
 writeFileSync(f,s)
 assert.deepEqual(verifyStop(doc,pin),readStop(f,pin))
 for(const bad of [s.replace('{','{"claim":null,'),s.slice(1),Buffer.from([0xff,0xfe]),s+' '.repeat(9000)]){
  writeFileSync(f,bad)
  assert.throws(()=>readStop(f,pin))
 }
})
