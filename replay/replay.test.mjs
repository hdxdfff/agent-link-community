import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {Buffer} from 'node:buffer'
import {sign} from 'node:crypto'
import {id,hash,now,keypair} from '../mesh/wire.mjs'
import {inspect,fixture,bytes,digest,expected} from './protocol.mjs'
import {Replay} from './worker.mjs'
if(!process.env.MARC_FIXTURE){
 test.skip('Set MARC_FIXTURE to the exact public lifecycle fixture to run the four replay tests',()=>{})
}else{
const content=readFileSync(process.env.MARC_FIXTURE)
assert.equal(hash(content),fixture)
const data=JSON.parse(content),items=[...data.objects,data.objects[1]]
function env(){
 const db=new DatabaseSync(':memory:')
 const ctx={storage:{sql:{exec:(s,...args)=>({toArray:()=>db.prepare(s).all(...args)})},
  transactionSync(fn){db.exec('begin');try{const v=fn();db.exec('commit');return v}catch(e){db.exec('rollback');throw e}},
  getAlarm:async()=>null,setAlarm:async()=>{}}}
 return ctx
}
function body(run,step,k){
 const object=items[step-1]
 const obj={run,step,object}
 if(k){
  obj.sender=k.key
  obj.signature=sign(null,bytes(run,step,digest(object)),{key:Buffer.from(k.secret,'base64url'),format:'der',type:'pkcs8'}).toString('base64url')
 }
 return obj
}
for(const k of [null,keypair()])test('re-open receiver, replay and verify '+(k?'signed':'unsigned'),async()=>{
 const ctx=env(),run=id(),t=now()
 let r=new Replay(ctx)
 for(let i=1;i<=3;i++)r.accept(body(run,i,k),t)
 const before=r.query('SELECT * FROM objects ORDER BY id')
 r=new Replay(ctx)
 const q=r.accept(body(run,4,k),t)
 const result=inspect(q,r.key.key,run,k?.key)
 assert.equal(result.logical,3)
 assert.equal(result.retrieve,1)
 assert.deepEqual(before,r.query('SELECT * FROM objects ORDER BY id'))
 assert.deepEqual(q,r.accept(body(run,4,k),t))
 const url='https://x/v1/proof/'+run
 assert.deepEqual(await (await r.fetch(new Request(url))).json(),q)
 const bad=structuredClone(q);bad.p.summary='{}'
 assert.throws(()=>inspect(bad,r.key.key,run,k?.key))
 assert.throws(()=>inspect(q,r.key.key,id(),k?.key))
 assert.throws(()=>inspect(q,keypair().key,run,k?.key))
 r.clean(t+7*86400)
 assert.equal((await r.fetch(new Request(url))).status,404)
 assert.equal(r.query('SELECT * FROM objects').length,0)
})
test('reject out of order, key swap, unsigned downgrade, malformed fixture and delayed input',()=>{
 const r=new Replay(env()),run=id(),k=keypair(),t=now()
 assert.throws(()=>r.accept(body(run,2,k)))
 r.accept(body(run,1,k),t)
 const b=body(run,2,k)
 assert.throws(()=>r.accept({...b,run:id()}))
 assert.throws(()=>r.accept(body(run,2)))
 assert.throws(()=>r.accept(body(run,2,keypair())))
 assert.throws(()=>r.accept({...b,object:{...b.object,carrier_role:'changed'}}))
 assert.throws(()=>r.accept({...b,object:{...b.object,untrusted:true}}))
 assert.throws(()=>r.accept(b,t+3601))
 assert.equal(r.query('SELECT * FROM objects').length,1)
})
test('fixed public fixture and protocol boundaries',async()=>{
 const r=new Replay(env())
 assert.deepEqual(items.map(digest),expected)
 assert.equal(data.task.marc_disclosure,null)
 const post=(path,n,kind)=>r.fetch(new Request('https://x'+path,{method:'POST',headers:{'content-type':kind,'content-length':String(n)},body:'{}'}))
 assert.equal((await post('/v1/deliver',3000,'application/json')).status,413)
 assert.equal((await post('/v1/deliver',2,'text/plain')).status,415)
 assert.equal((await post('/v1/execute',2,'application/json')).status,404)
})
}
