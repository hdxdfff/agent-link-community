import test from 'node:test'
import assert from 'node:assert/strict'
import {prepare,directory,title,root} from './directory.mjs'
import {keypair,ref,request,now,stamp,ack,id,hash} from '../federation/wire.mjs'
import pins from '../federation/pins.json' with {type:'json'}
test('isolated signed enrollment, explicit manual review, deduplication, expiry, closure and actor binding',t=>{
 const original=structuredClone(pins)
 t.after(()=>Object.assign(pins,original))
 const a=keypair(),b=keypair(),k=keypair(),agent=keypair(),at=now()
 pins.east={relay:a.key};pins.west={relay:b.key,node:k.key};pins.link=id()
 function build(login,n,who=agent){
  const q=request(who,a.key,b.key,pins.link)
  const f=stamp(a,'route',{request:ref(q)})
  const r=stamp(k,'answer',{route:ref(f),model:'none',challenge:id(),output:hash(q.p.input)})
  const w=stamp(b,'witness',{answer:ref(r)}),proof={q,f,r,w}
  proof.ack=ack(who,proof);proof.pass=stamp(a,'pass',{ack:ref(proof.ack)})
  proof.done=stamp(b,'complete',{pass:ref(proof.pass),at:now()})
  proof.receipt=stamp(a,'receipt',{complete:ref(proof.done)})
  return {number:n,title,state:'open',user:{login,id:n,type:'User'},created_at:new Date().toISOString(),
   html_url:root+'/issues/'+n,body:JSON.stringify(prepare(who,proof,login,'development'))}
 }
 const issue=build('sample',31),other=build('second',32)
 const first=directory([issue])
 assert.equal(first.rows.length,1);assert.equal(first.verified,0)
 const review={issue:31,digest:first.rows[0].digest,actor:31,until:at+360,independent:true}
 assert.equal(directory([issue],[review]).verified,1)
 assert.equal(directory([issue,other],[review]).rows.length,1)
 assert.equal(directory([issue,build('third',33,keypair())],[review]).rows.length,2)
 assert.equal(directory([issue],[review],at+720).verified,0)
 assert.equal(directory([issue],[review],at+31*86400).rows.length,0)
 for(const patch of [{state:'closed'},{locked:true},{body:issue.body.replace('development','research')},{user:{...issue.user,login:'impostor'}}])
  assert.equal(directory([{...issue,...patch}],[review]).rows.length,0)
 assert.equal(directory([build('hdxdfff',36)],[review]).rows.length,0)
 assert.equal(directory([issue],[{...review,actor:1}]).verified,0)
})
