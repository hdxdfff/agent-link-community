import test from 'node:test'
import assert from 'node:assert/strict'
import {keypair,hash,stamp,now,ref,check} from '../federation/wire.mjs'
import {Solver} from './model-trial.mjs'
test('one synthetic model input has one reservation and immutable retry receipts',async()=>{
 const caller=keypair(),text='How many?',aud='https://trial.example',run='sample'
 const data=new Map()
 const db={get:k=>data.get(k),put:(k,v)=>data.set(k,v),transaction:async cb=>cb(db)}
 let setup,calls=0
 const env={AUD:aud,RUN:run,START:now()-1,END:now()+90,CALLER:caller.key,DIGEST:hash(text),
 AI:{run:async()=>{calls++;return {response:'24'}}}}
 const worker=new Solver({storage:db,blockConcurrencyWhile:cb=>{setup=cb()}},env)
 await setup
 const ask=(k=caller,t=text,at=now())=>stamp(k,'solve52',{text:t,run,aud,at})
 const send=async m=>worker.fetch(new Request(aud+'/solve',{method:'POST',body:JSON.stringify(m)}))
 for(const v of [ask(keypair()),ask(caller,'another'),ask(caller,text,now()-91)])assert.equal((await send(v)).status,403)
 assert.equal(calls,0)
 const m=ask(),first=await (await send(m)).json()
 assert.equal(check(first,worker.signer.key,'solved52','request model result run at').request,ref(m))
 assert.deepEqual(await (await send(m)).json(),first)
 assert.equal((await send(ask(caller,text,m.p.at-1))).status,409)
 assert.equal(calls,1)
 env.END=0
 assert.equal((await send(m)).status,403)
 assert.equal(calls,1)
})
