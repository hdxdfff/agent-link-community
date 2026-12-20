import {test} from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {generateKeyPairSync,randomBytes} from 'node:crypto'
import {signingPin,envelope,accept,sha256} from './codec.mjs'
import {vault,endpoint} from './service.mjs'
import {operator,code} from './operator.mjs'

function bench(t){
 const dir=mkdtempSync(join(tmpdir(),'duet-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const key=()=>generateKeyPairSync('ed25519').privateKey
 const local=key(),other=key(),admin=key()
 const slot=k=>({pin:signingPin(k),id:randomBytes(16).toString('hex')})
 const start=Math.floor(Date.now()/1000),end=start+300
 const c={origin:'https://trial.invalid',peer:'https://other.invalid/test',AL:slot(local),AF:slot(other),
   owner:signingPin(admin),start,end,active:true}
 const storage=new Map([['trial',{pk:c.AL.pin,secret:local.export({format:'der',type:'pkcs8'}).toString('hex')}]])
 storage.put=(k,v)=>storage.set(k,v)
 let at=start
 const env={TRIAL:{idFromName:s=>s,get:()=>({fetch:(u,init)=>node.fetch(new Request(u,init))})}}
 const node=new (vault(c,()=>at))({storage,blockConcurrencyWhile:f=>f()})
 const edge=endpoint(c)
 const sends=[]
 const world={c,sends,clock:t=>{at=t}}
 async function transport(url,init){
  assert.equal(init.redirect,'error')
  if(url===c.origin+'/owner')return edge.fetch(new Request(url,init),env)
  assert.equal(url,c.peer)
  sends.push(Buffer.from(init.body))
  if(world.trap)return world.trap(init.body)
  world.inbox=accept(c,'AF',other,init.body,world.inbox,at)
  return new Response(world.inbox.body)
 }
 world.receive=()=>edge.fetch(new Request(c.origin+'/v1/check',
  {method:'POST',body:envelope(other,'AF',c.AF.id),headers:{'content-type':'text/plain'}}),env)
 world.me=operator(c,admin,dir,transport,()=>at)
 world.reopen=()=>operator(c,admin,dir,transport,()=>at)
 return world
}
test('one owner approval and two independent operator paths enforce a four-POST scope',async t=>{
 const f=bench(t),{c,me,sends,receive}=f
 const wrong={...c,peer:'https://other.invalid/unapproved'}
 await assert.rejects(me.exchange(code(wrong)))
 assert.equal(sends.length,0)
 const pair=await Promise.allSettled([me.exchange(code(c)),f.reopen().exchange(code(c))])
 assert.equal(pair.filter(r=>r.status==='fulfilled').length,1)
 assert.equal(sends.length,2)
 assert.ok(sends[0].equals(sends[1]))
 assert.equal(f.inbox.runs,1)
 const before=await me.status()
 assert.equal(before.calls,0)
 assert.equal(before.out,sha256(sends[0]))
 const one=await (await receive()).text(),two=await (await receive()).text()
 assert.equal(one,two)
 const after=await me.status()
 assert.deepEqual([after.runs,after.calls,after.resultHash],[1,2,sha256(one)])
 assert.ok((await me.stop()).stopped)
 assert.equal((await receive()).status,410)
})
test('no ambiguous network retries, only the explicitly agreed identical second POST',async t=>{
 for(const trap of [()=>{throw Error('network')},()=>new Response('wrong'),
   ()=>Response.redirect('https://unapproved.invalid'),()=>new Response(Buffer.alloc(2000))]){
  const f=bench(t)
  f.trap=trap
  await assert.rejects(f.me.exchange(code(f.c)))
  await assert.rejects(f.reopen().exchange(code(f.c)))
  assert.equal(f.sends.length,1)
 }
})
test('no activation outside the interval or with unrelated endpoints',async t=>{
 const f=bench(t)
 f.clock(f.c.end)
 await assert.rejects(f.me.exchange(code(f.c)))
 for(const peer of [f.c.origin+'/v1/check','https://u@other.invalid/path','http://bad.invalid/','https://other.invalid/?q=1'])
  assert.throws(()=>code({...f.c,peer}))
 assert.equal(f.sends.length,0)
})
