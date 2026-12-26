import test from 'node:test'
import assert from 'node:assert/strict'
import {plan,review,signPlan,approved} from './agreement.mjs'
import {keypair,now,request} from './wire.mjs'
import {Hub} from './consented.mjs'
function fixture(){
 const a=keypair(),b=keypair(),relay=keypair(),agent=keypair(),partner=keypair()
 const site=(s,k,r,n)=>({url:'https://demo-'+s+'.'+s+'.workers.dev',relay:r.key,node:n.key,operator:k.key})
 const p=plan(site('left',a,relay,agent),site('right',b,keypair(),partner),'checksum')
 const digest=review(p)
 const bundle={plan:p,left:signPlan(p,'left',digest,a),right:signPlan(p,'right',digest,b)}
 const env={CONSENT42:JSON.stringify(bundle),EXPECT42:digest,SIDE42:'left',ORIGIN:p.right.url,LINK:p.link,
  NODE:partner.key,RELAY:p.right.relay,UNTIL:p.until,AUTO_UNTIL:p.until,EXAMPLE:'retry',PUBLIC:'no',MODE:p.mode,PUBLISH:'yes'}
 return {a,b,p,relay,agent,partner,digest,bundle,env}
}
test('operator approval covers both identities, mode, route, deadline and fresh link',()=>{
 const {a,p,digest,bundle}=fixture()
 assert.ok(approved(bundle,digest)<=now())
 assert.throws(()=>signPlan(p,'right',digest,a))
 assert.throws(()=>signPlan(p,'left',digest,a,p.until))
 assert.throws(()=>approved({...bundle,right:bundle.left},digest))
 for(const mutate of [x=>x.mode='incident',x=>x.left.node=x.right.node,x=>x.right.url=x.left.url,
  x=>x.until++,x=>x.right.url+='@example.org',x=>x.link='a'.repeat(32),x=>x.left.operator=x.right.operator]){
  const bad=structuredClone(bundle)
  mutate(bad.plan)
  assert.throws(()=>approved(bad,review(bad.plan)))
 }
})
test('runtime refuses widened policy, a foreign key, a second job or a substitution after restart',async()=>{
 const {p,env,relay,agent,partner}=fixture()
 const map=new Map([['keys',{relay,agent}]])
 const storage={get:k=>map.get(k),put:(k,v)=>map.set(k,v),transaction:fn=>fn(storage)}
 async function load(overrides={}){
  let ready
  const h=new Hub({storage,blockConcurrencyWhile:f=>{ready=f()}},{...env,...overrides})
  await ready
  return h
 }
 for(const patch of [{PUBLIC:'yes'},{MODE:'incident'},{UNTIL:p.until+1},{ORIGIN:p.left.url},{CONSENT42:'{}'},{SIDE42:'right'}]){
  const h=await load(patch)
  assert.throws(()=>h.policy())
 }
 const h=await load(),q=request(partner,p.right.relay,relay.key,p.link)
 h.policy()
 assert.throws(()=>h.allowed({...q.p,key:keypair().key},true))
 assert.throws(()=>h.allowed({...q.p,service:'incident'},true))
 assert.throws(()=>h.allowed({...q.p,at:p.start-1},true))
 await h.reserve(q.p)
 await assert.rejects((await load()).reserve(request(partner,p.right.relay,relay.key,p.link).p))
})
