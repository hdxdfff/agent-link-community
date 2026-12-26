import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {sign} from 'node:crypto'
import {raw,keypair,id,stamp,ref,now} from '../federation/wire.mjs'
import {Names,origin as aud} from './worker.mjs'
import {sign as offer} from '../open48/protocol.mjs'
function init(){
 const db=new DatabaseSync(':memory:')
 const names=new Names({storage:{sql:{exec:(q,...a)=>({toArray:()=>db.prepare(q).all(...a)})}}})
 return (op,body)=>{db.exec('BEGIN');try{const v=names.apply(op,body,now(),'test');db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}}
}
function user(name,root=keypair()){
 const k=keypair()
 const msg=(op,data)=>stamp(k,op+'50',{at:now(),aud,nonce:id(),name,...data})
 const a='al49.'+k.key+'.'+keypair().key
 const card=a+'.'+sign(null,Buffer.from(a),{key:Buffer.from(k.secret,'base64url'),type:'pkcs8',format:'der'}).toString('base64url')
 return {k,root,name,act:(op,target,fields={})=>({msg:msg(op,{...(target?{target:target.k.key}:{}),...fields})}),
  bind(prior=''){const m=msg('enroll',{card,prior,root:root.key});return {msg:m,recovery:stamp(root,'bind50',{digest:ref(m),aud})}}}
}
test('rotating the device retains the name but invalidates old sessions and inbound grants',()=>{
 const run=init(),a=user('alice'),b=user('bobby')
 const body=a.bind()
 run('enroll',body);run('enroll',b.bind())
 assert.throws(()=>run('enroll',body))
 assert.throws(()=>run('enroll',user('alice').bind(a.k.key)))
 assert.throws(()=>run('list',user('alice').act('list')))
 assert.equal(run('invite',a.act('invite',b)).epoch,'')
 const service=offer(a.k,'publish',{label:'sealed50-bytes',peer:b.k.key,until:now()+900,limit:3,listed:0})
 const share=()=>({...a.act('share',b,{offer:ref(service)}),service})
 assert.throws(()=>run('share',share()))
 const {epoch}=run('invite',b.act('invite',a));assert.ok(epoch)
 run('share',share())
 assert.equal(run('list',b.act('list')).people[0].service.sig,service.sig)
 run('drop',a.act('drop',b))
 assert.equal(run('list',b.act('list')).people.length,0)
 run('invite',a.act('invite',b))
 assert.notEqual(run('invite',b.act('invite',a)).epoch,epoch)
 const next=user('alice',a.root)
 run('enroll',next.bind(a.k.key))
 assert.throws(()=>run('pair',a.act('pair',b)))
 assert.throws(()=>run('enroll',a.bind()))
 assert.equal(run('list',next.act('list')).people.length,0)
 assert.equal(run('list',b.act('list')).people.length,0)
})
test('registered names bind exact keys, audiences and signatures',()=>{
 const run=init(),alice=user('alice'),b=user('bobby')
 run('enroll',alice.bind())
 assert.throws(()=>run('enroll',user('admin').bind()))
 const forged=b.act('find',null,{name:'alice'});forged.msg.p.aud='wrong'
 assert.throws(()=>run('find',forged))
 const fake=b.bind();fake.recovery=alice.bind().recovery
 assert.throws(()=>run('enroll',fake))
 assert.equal(run('find',b.act('find',null,{name:'alice'})).entry.msg.p.key,alice.k.key)
})
test('linked device needs a primary signature, carries no grant power, and is revoked at read and send',()=>{
 const run=init(),a=user('alpha'),b=user('bravo'),g=user('alpha')
 run('enroll',a.bind());run('enroll',b.bind());run('invite',a.act('invite',b))
 const {epoch}=run('invite',b.act('invite',a))
 const code=id().slice(0,12),card=g.bind().msg.p.card
 const ask=()=>g.act('history',b,{epoch,after:0})
 assert.throws(()=>run('history',ask()))
 run('join',g.act('join',null,{code,card}))
 assert.throws(()=>run('preview',b.act('preview',null,{code})))
 assert.equal(run('preview',a.act('preview',null,{code})).card,card)
 assert.throws(()=>run('attach',g.act('attach',null,{code,card,until:now()+600})))
 run('attach',a.act('attach',null,{code,card,until:now()+600}))
 assert.throws(()=>run('drop',g.act('drop',b)))
 const {roster}=run('history',ask())
 const boxes=JSON.stringify([a.k.key,b.k.key,g.k.key].sort().map(s=>[s,'a'.repeat(80)]))
 const send=()=>g.act('line',b,{sender:a.k.key,epoch,boxes,roster})
 const draft=send(),ack=run('line',draft)
 assert.equal(run('line',draft).id,ack.id)
 assert.equal(run('history',ask()).lines.length,1)
 assert.equal(run('history',b.act('history',a,{epoch,after:0})).lines.length,1)
 assert.throws(()=>run('history',g.act('history',b,{epoch:'changed',after:0})))
 run('unpair',a.act('unpair',g))
 assert.throws(()=>run('history',ask()))
 assert.throws(()=>run('line',send()))
 assert.throws(()=>run('line',a.act('line',b,{sender:a.k.key,epoch,boxes,roster})))
 run('drop',b.act('drop',a))
 assert.throws(()=>run('history',a.act('history',b,{epoch,after:0})))
})
test('recovery invalidates pending device codes',()=>{
 const run=init(),a=user('alpha'),g=user('alpha'),next=user('alpha',a.root)
 run('enroll',a.bind())
 const code=id().slice(0,12),card=g.bind().msg.p.card
 run('join',g.act('join',null,{code,card}))
 run('enroll',next.bind(a.k.key))
 assert.throws(()=>run('preview',next.act('preview',null,{code})))
})
