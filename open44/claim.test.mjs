import {submission,match} from '../genesis45/pair.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {attest,inspectReport} from './claim.mjs'
import {decide} from '../intake.mjs'
import {plan,review,signPlan} from '../federation/agreement.mjs'
import {keypair,stamp,ref,request,ack,hash,id,now} from '../federation/wire.mjs'
test('issue reports bind to both directions, age, approvals, issue and author. No network',()=>{
 const side=(name)=>{
  const r=keypair(),k=keypair(),o=keypair()
  return {r,k,o,site:{relay:r.key,node:k.key,operator:o.key,url:'https://demo-'+name+'.same.workers.dev'}}
 }
 const a=side('one'),b=side('two'),p=plan(a.site,b.site,'checksum'),d=review(p)
 const bundle={plan:p,left:signPlan(p,'left',d,a.o),right:signPlan(p,'right',d,b.o)}
 function stats(x,y){
  const q=request(x.k,x.r.key,y.r.key,p.link),f=stamp(x.r,'route',{request:ref(q)})
  const r=stamp(y.k,'answer',{route:ref(f),output:hash(q.p.input),challenge:id(),model:'none'})
  const w=stamp(y.r,'witness',{answer:ref(r)})
  const t={q,f,r,w}
  t.ack=ack(x.k,t)
  t.pass=stamp(x.r,'pass',{ack:ref(t.ack)})
  t.done=stamp(y.r,'complete',{pass:ref(t.pass),at:now()})
  t.receipt=stamp(x.r,'receipt',{complete:ref(t.done)})
  return stamp(x.r,'stats',{at:now(),data:JSON.stringify({proof:t})})
 }
 const record={bundle,left:stats(a,b),right:stats(b,a)}
 const entry=attest(record,a.o,'tester',77,d)
 const validate=(x,login='tester',issue=77,t=now())=>inspectReport(x,login,issue,0,t)
 assert.equal(validate(entry).sameNamespace,true)
 assert.throws(()=>validate(entry,'other'))
 assert.throws(()=>validate(entry,'tester',78))
 assert.throws(()=>validate(entry,'tester',77,now()+1900))
 assert.throws(()=>validate({...entry,right:entry.left}))
 assert.throws(()=>attest(record,keypair(),'tester',77,d))
 const user={id:1,type:'User',login:'tester'}
 const issue={number:77,user,title:'/agent-link trial',state:'open',comments:2,created_at:new Date().toISOString()}
 const rows=[{user:{type:'Bot',login:'github-actions[bot]'},body:'<!-- agent-link-35-welcome -->'},
  {user,id:100,body:'/agent-link report44\n'+JSON.stringify(entry)}]
 assert.match(decide(issue,rows).body,/Shared deployment namespace/)
 const report=(id,who,key,num,r=record)=>{
  const user={id,type:'User',login:who}
  const posted=issue.created_at
  return submission({...issue,user,number:num,comments:1},[{id:id+7,user,created_at:posted,updated_at:posted,
   issue_url:'https://api.github.com/repos/hdxdfff/agent-link-community/issues/'+num,
   body:'/agent-link report44\n'+JSON.stringify(attest(r,key,who,num,d))}])
 }
 const one=report(10,'alice',a.o,10),two=report(12,'bob',b.o,11)
 assert.equal(match(one,two).disposition,'shared-namespace')
 assert.equal(match(one,two).verifiedIndependent,false)
 assert.throws(()=>match(one,report(10,'alice',b.o,12)))
 assert.throws(()=>match(one,report(12,'bob',a.o,11)))
 assert.throws(()=>match(one,report(12,'bob',b.o,11,{...record,left:stats(a,b)})))
 assert.throws(()=>match(one,{...two,links:two.links.slice().reverse()}))
 issue.number++
 assert.match(decide(issue,rows).body,/Verification failed/)
})
