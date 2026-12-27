import {before,after,test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,cpSync,rmSync,readFileSync,writeFileSync,readdirSync,linkSync,lstatSync,symlinkSync} from 'node:fs'
import {names,saveFolder,summarize,verifyFolder} from './records.mjs'

const cli=fileURLToPath(new URL('../ready.mjs',import.meta.url))
const root=mkdtempSync(join(tmpdir(),'al-operator-check-'))
const folder=join(root,'operator 演练')
const archive={}
let report,pin
const command=(...a)=>spawnSync(process.execPath,[cli,...a],{cwd:root,timeout:60000,encoding:'utf8',windowsHide:true,
 env:{...process.env,AL38_PEERS:join(root,'not-a-profile'),TEMP:root,TMP:root,TMPDIR:root}})
before(()=>{
 const r=command('--save',folder,'--json')
 assert.equal(r.status,0,r.stderr)
 report=JSON.parse(r.stdout)
 pin=report.fingerprint
 for(const name of names)archive[name]=JSON.parse(readFileSync(join(folder,name),'utf8'))
})
after(()=>rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:120}))
test('fresh CLI processes leave only five public records in the test directory',()=>{
 assert.deepEqual(readdirSync(root),['operator 演练'])
 assert.deepEqual(readdirSync(folder).sort(),[...names].sort())
 for(const k of names){
  const stat=lstatSync(join(folder,k))
  assert.equal(stat.nlink,1)
  if(process.platform!=='win32')assert.equal(stat.mode&0o077,0)
 }
 assert.doesNotMatch(JSON.stringify([archive,report]),/secret|private|password|operator\.key|wrangler|access_token/i)
 assert.equal(report.workAuthorized,false)
 assert.equal(report.independentOperatorConfirmed,false)
 assert.equal(report.action,'none')
 assert.deepEqual(report.localObservations.map(x=>[x.requests,x.acknowledgements,x.interrupted]),
  [[2,2,false],[2,2,true],[2,2,true],[0,0,false]])
})
test('same signature counts, different signed states, no runtime claims during offline verification',()=>{
 const result=command('--verify',folder,pin,'--json')
 assert.equal(result.status,0,result.stderr)
 const read=JSON.parse(result.stdout)
 assert.equal(Object.hasOwn(read,'localObservations'),false)
 assert.deepEqual(read.signedRecords,report.signedRecords)
 assert.deepEqual(read.signedRecords.map(x=>[x.status,x.signatures,x.completionClosures,x.jointCompletion]),
  [['complete',17,2,true],['complete',17,2,true],['cancelled',17,1,false],['closed',6,0,false]])
 assert.match(command('--verify',folder,pin,'--zh').stdout,/已取消/)
})
test('confirmed fingerprint required and existing data cannot be overwritten',()=>{
 const wrong=(pin[0]==='a'?'b':'a')+pin.slice(1)
 for(const args of [['--verify',folder],['--verify',folder,wrong],['--save',folder],
   ['--json','--json'],['--verify',folder,pin,'--save','another'],['--url','https://invalid.invalid']]){
  const p=command(...args)
  assert.equal(p.status,1)
  assert.equal(p.stdout,'')
  assert.ok(!p.stderr.includes(root))
 }
 assert.throws(()=>saveFolder(folder,archive))
 assert.equal(verifyFolder(folder,pin).fingerprint,pin)
})
const flip=s=>(s[0]==='a'?'b':'a')+s.slice(1)
const bad=[
 ['non-proof field',a=>a['receipt-1.json'].owner='approved'],
 ['mutated answer',a=>a['receipt-2.json'].bundle.legs[1].answer.p.output='a'.repeat(64)],
 ['swapped completion',a=>a['receipt-2.json'].closures[0]=a['receipt-1.json'].closures[0]],
 ['copied receipt',a=>a['receipt-2.json']=a['receipt-1.json']],
 ['reversed signed rounds',a=>[a['receipt-2.json'],a['receipt-1.json']]=[a['receipt-1.json'],a['receipt-2.json']]],
 ['missing cancellation',a=>delete a['stop.json']],
 ['different host stop',a=>a['stop.json'].closed=a['withdrawn.json'].closures[0]],
 ['forged completion',a=>a['stop.json'].closed.p.state='complete'],
 ['altered visitor signature',a=>{const m=a['visitor.json'].closed;m.sig=flip(m.sig)}],
 ['swapped offers',a=>a['withdrawn.json'].offers=a['receipt-1.json'].bundle.offers],
 ['missing second closure',a=>a['withdrawn.json'].closures.pop()],
 ['false ownership claim',a=>a.independentOperatorConfirmed=true],
 ['status attached to stop',a=>a['withdrawn.json'].status='pass'],
 ['overriding a signed closure',a=>a['withdrawn.json'].closures[0].p.summary='approved'],
 ['duplicate withdrawal',a=>a['withdrawn.json'].closures[1]=a['withdrawn.json'].closures[0]]
]
for(const [reason,change] of bad)test('reject before allowing a new fingerprint, '+reason,()=>{
 const v=structuredClone(archive)
 change(v)
 assert.throws(()=>summarize(v))
})
function copy(){
 const target=mkdtempSync(join(root,'copy-'))
 cpSync(folder,target,{recursive:true})
 return target
}
for(const [name,fn] of [
 ['missing file',(d,p)=>rmSync(p)],
 ['extra file',d=>writeFileSync(join(d,'another'),'{}')],
 ['subdirectory',(d,p)=>{rmSync(p);cpSync(folder,p,{recursive:true})}],
 ['oversized record',(d,p)=>writeFileSync(p,' '.repeat(32769))],
 ['duplicate JSON field',(d,p)=>writeFileSync(p,readFileSync(p,'utf8').replace('{','{"closed": {},'))],
 ['hard link',(d,p)=>linkSync(p,join(root,'copy-link'))],
 ['invalid UTF-8',(d,p)=>writeFileSync(p,Buffer.from([0xff,0xfe,0xff]))]
])test('fail closed on '+name,()=>{
 const d=copy()
 fn(d,join(d,'stop.json'))
 assert.throws(()=>verifyFolder(d,pin))
})
test('reject linked folders and, on POSIX, linked files',()=>{
 const link=join(root,'sym-dir')
 symlinkSync(folder,link,process.platform==='win32'?'junction':'dir')
 assert.throws(()=>verifyFolder(link,pin))
 assert.throws(()=>verifyFolder(link+'/',pin))
 if(process.platform==='win32')return
 const d=copy(),p=join(d,'stop.json')
 rmSync(p)
 symlinkSync(join(folder,'stop.json'),p)
 assert.throws(()=>verifyFolder(d,pin))
})
test('evidence reader imports cleanly when the parent is a stdin program',()=>{
 const cmd=spawnSync(process.execPath,['--input-type=module','-'],{encoding:'utf8',
  input:'import '+JSON.stringify(new URL('./records.mjs',import.meta.url).href)})
 assert.equal(cmd.status,0)
 assert.equal(cmd.stdout,'')
})
