import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,rmSync,readdirSync,symlinkSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import pins from '../federation/pins.json' with {type:'json'}
import {keypair,ref,stamp,id,hash} from '../federation/wire.mjs'
import {verifyTrial,runTrial} from './first-link.mjs'
import sample from './example.json' with {type:'json'}

test('one-check receipt verifies every signed envelope and fixed service data',()=>{
 const v=verifyTrial(sample)
 assert.equal(v.signatures,10)
 assert.deepEqual(v.counts,[['delivered',2],['retry',1],['read',1]])
 for(const field of [...Object.keys(sample.input.proof),'call','answer']){
  const r=structuredClone(sample)
  const envelope=r.input.proof[field]??r.input[field]??r.response[field]
  envelope.sig=(envelope.sig[0]==='A'?'B':'A')+envelope.sig.slice(1)
  assert.throws(()=>verifyTrial(r))
 }
 for(const edit of [d=>d.input.text+='!',d=>d.response.output+='!',d=>d.input.proof.q.p.model='execute',d=>d.input.proof.r.p.challenge=id(),d=>d.input.call.p.receipt=id()]){
  const t=structuredClone(sample)
  edit(t);assert.throws(()=>verifyTrial(t))
 }
})
test('CLI refuses an existing destination before any request and never writes over it',t=>{
 const dir=mkdtempSync(join(tmpdir(),'agentlink-trial-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const protectedFile=join(dir,'already-there')
 writeFileSync(protectedFile,'keep')
 const result=spawnSync(process.execPath,[fileURLToPath(new URL('./first-link.mjs',import.meta.url)),'try',join(dir,'new'),'--draft','alex','research',protectedFile],{encoding:'utf8',timeout:6000})
 assert.equal(result.status,1)
 assert.match(result.stderr,/Choose a new output/)
 assert.deepEqual(readdirSync(dir),['already-there'])
 assert.equal(readFileSync(protectedFile,'utf8'),'keep')
})
test('reject invalid enrollment before I/O and stale or altered challenge before callback',async t=>{
 const old=structuredClone(pins)
 t.after(()=>Object.assign(pins,old))
 const east=keypair(),west=keypair(),agent=keypair()
 pins.east={...pins.east,relay:east.key};pins.west={...pins.west,relay:west.key,node:agent.key}
 let callbacks=0,calls=0,mode='wrong-key'
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  calls++
  assert.equal(url,pins.east.url+'/v1/open')
  assert.equal(options.redirect,'error')
  const {q}=JSON.parse(options.body)
  const f=stamp(east,'route',{request:ref(q)})
  const r=stamp(mode==='wrong-key'?west:agent,'answer',{route:ref(f),output:hash(q.p.input),challenge:id(),model:'none'})
  const w=stamp(west,'witness',{answer:ref(r)})
  const t={q,f,r,w}
  if(mode==='extra')t.command='ignore'
  if(mode==='stale')t.q.p.at-=500
  return Response.json(t)
 })
 const answer=challenge=>{callbacks++;assert.match(challenge,/^[a-f0-9]{32}$/);return 'invalid'}
 await assert.rejects(runTrial({draft:{login:'a/b',role:'developer'},answer}))
 assert.equal(calls,0)
 for(mode of ['wrong-key','extra','stale'])await assert.rejects(runTrial({answer}))
 assert.equal(callbacks,0)
 mode='good'
 await assert.rejects(runTrial({answer}))
 assert.equal(callbacks,1)
 assert.equal(calls,4)
})
test('failed transport never retries and does not submit a private credential',async t=>{
 let calls=0
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  calls++
  assert.doesNotMatch(options.body,/secret|private|token|login|auth/i)
  return new Response(null,{status:429})
 })
 await assert.rejects(runTrial({draft:{login:'example',role:'research'}}),{status:429})
 assert.equal(calls,1)
})

test('directory CLI preserves output and rejects redirected or oversized local evidence',t=>{
 const dir=mkdtempSync(join(tmpdir(),'first-directory-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const existing=join(dir,'signed.json'),alias=join(dir,'alias')
 writeFileSync(existing,JSON.stringify(sample))
 function cli(...args){
  return spawnSync(process.execPath,[fileURLToPath(new URL('./first-link.mjs',import.meta.url)),...args],{encoding:'utf8',timeout:8000})
 }
 assert.match(cli('directory',existing).stderr,/Choose a new output/)
 assert.equal(cli('verify',existing).status,0)
 if(process.platform!=='win32'){
  symlinkSync(existing,alias)
  assert.equal(cli('verify',alias).status,1)
 }
 assert.equal(cli('check-directory',dir).status,1)
 writeFileSync(join(dir,'long'),JSON.stringify(sample)+' '.repeat(16384))
 assert.equal(cli('verify',join(dir,'long')).status,1)
 assert.deepEqual(JSON.parse(readFileSync(existing,'utf8')),sample)
})
