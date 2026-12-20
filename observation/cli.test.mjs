import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const path=f=>fileURLToPath(new URL(f,import.meta.url))
const file=f=>JSON.parse(readFileSync(f))
const cli=process.env.AL_TEST_RECEIPT_CLI||path('cli.mjs')
function run(args,status=0){
 const r=spawnSync(process.execPath,[cli,...args],{timeout:8000,encoding:'utf8'})
 assert.equal(r.status,status,r.stderr)
 return r.stdout?JSON.parse(r.stdout):null
}
const trial=t=>{
 const dir=mkdtempSync(join(tmpdir(),'observation-cli-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 return f=>join(dir,f)
}
test('offline first visit, exact bytes, both reviews and existing path protection',t=>{
 const p=trial(t)
 const a=run(['init',p('a'),'sender']),b=run(['init',p('b'),'observer'])
 assert.ok(a.offline&&b.offline)
 run(['init',p('a'),'sender'],1)
 const bytes=Buffer.from('é\r\n🙂\n')
 writeFileSync(p('report'),bytes)
 const digest=run(['describe',p('report')])
 assert.equal(digest.bytes,bytes.length)
 const args=['plan',a.address,b.address,digest.suggestedID,String(digest.bytes),digest.sha256,
  '2026-12-20T05:00:00Z','2026-12-20T06:00:00Z',p('plan')]
 assert.equal(run(args).plan.bytes,bytes.length)
 run(args,1)
 const left=run(['review',p('a'),p('plan')]),right=run(['review',p('b'),p('plan')])
 assert.equal(left.code,right.code)
 assert.deepEqual([left.clientRequests,right.clientRequests],[0,0])
 run(['send',p('a'),p('report')],1)
 assert.ok(run(['stop',p('a')]).stopped)
})
test('public record offline, corrupted and ambiguous inputs fail closed',t=>{
 const p=trial(t),record=path('sample/observation.json'),args=['compare',path('sample/plan.json')]
 assert.equal(run(args).hidden.outcome,'unknown')
 assert.equal(run([...args,record]).revealed.action,'do-not-resend')
 const e=file(record)
 writeFileSync(p('ambiguous'),JSON.stringify(e).replace('"count":1','"count":2,"count":1'))
 assert.equal(run([...args,p('ambiguous')],1).outcome,'unknown')
 e.p.count++
 writeFileSync(p('invalid'),JSON.stringify(e))
 assert.equal(run([...args,p('invalid')],2).revealed.outcome,'unknown')
})
test('Messenger export, offline sample, comparison code and invalid data',t=>{
 const p=trial(t),f=p('delivery.json')
 const sample=run(['sample'])
 assert.ok(sample.sample&&sample.verified&&sample.offline&&sample.clientRead)
 assert.equal(sample.signatures,4)
 assert.equal(sample.executionConfirmed,false)
 const {q:query,receipt}=file(path('sample/read.json'))
 const raw=JSON.stringify({query,receipt})
 writeFileSync(f,raw+'\n')
 const v=run(['verify',f])
 assert.ok(v.verified&&v.offline&&!v.expectedCodeMatched)
 assert.equal(v.code,sample.code)
 assert.equal(run(['verify',f,v.code]).expectedCodeMatched,true)
 const invalid=['0'.repeat(64),'x',v.code.slice(1),'']
 for(const code of invalid)assert.equal(run(['verify',f,code],1).verified,false)
 for(const bytes of [raw.replace('"query":','"query":null,"query":'),raw.replace(query.p.target,'0'.repeat(32)),'x'.repeat(12289)]){
  writeFileSync(f,bytes)
  assert.equal(run(['verify',f],1).verified,false)
 }
})

test('match never falls through to live commands or accepts unrelated files',()=>{
 const wrong=path('sample/read.json')
 for(const args of [['match'],['match',wrong,wrong,'0'.repeat(64)]]){
  const r=run(args,1)
  assert.equal(r.verified,false)
  assert.equal(r.offline,true)
 }
})
