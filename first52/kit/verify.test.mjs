import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {copyFileSync,existsSync,linkSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync,rmSync,unlinkSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'

const here=dirname(fileURLToPath(import.meta.url))
const tmp=mkdtempSync(join(tmpdir(),'agent-link-kit-'))
const dir=join(tmp,'本机 offline')
const source=join(dir,'beacon','sample-tasks')
const hash=b=>createHash('sha256').update(b).digest('hex')
const net=join(tmp,'network.log')
const hook=join(tmp,'offline.mjs')
const inputs=['original.json','complete.json','cancel.json']
const blocked='NO PUBLIC REQUESTS IN THIS TEST'
const read=n=>readFileSync(join(source,n))
const pin=()=>hash(read('original.json'))
function save(name){
 const dest=join(dir,name)
 mkdirSync(dest)
 for(const file of inputs)copyFileSync(join(source,file),join(dest,file))
 return dest
}
before(()=>{
 // A source checkout builds its own copy. The published ZIP needs Node only.
 let base=here
 if(!existsSync(join(here,'BUNDLED.sha256'))){
  const build=join(tmp,'build')
  for(const args of [[join(here,'pack.py'),build],
   ['-m','zipfile','-e',join(build,'AgentLink-Developer-Kit-1.0.0.zip'),tmp]]){
   const r=spawnSync(process.platform==='win32'?'python':'python3',['-IB',...args],{cwd:tmp,encoding:'utf8',windowsHide:true})
   assert.equal(r.status,0,'Cannot build temporary kit')
  }
  base=join(tmp,'AgentLink-Developer-Kit-1.0.0')
 }
 const index=readFileSync(join(base,'BUNDLED.sha256'),'utf8')
 assert.ok(readFileSync(join(base,'start.mjs'),'utf8').includes("const bundled='"+hash(index)+"'"))
 for(const part of ['start.mjs','BUNDLED.sha256',...index.trim().split('\n').map(s=>s.slice(66))]){
  assert.ok(!part.includes('..')&&/^[a-zA-Z0-9][a-zA-Z0-9_./-]*$/.test(part))
  const dest=join(dir,part)
  mkdirSync(dirname(dest),{recursive:true})
  copyFileSync(join(base,part),dest)
 }
 writeFileSync(hook,'import {appendFileSync} from "node:fs";globalThis.fetch=async()=>{appendFileSync('+
  JSON.stringify(net)+',"denied");throw Error('+JSON.stringify(blocked)+')}\n')
})
after(()=>rmSync(tmp,{recursive:true,force:true,maxRetries:4,retryDelay:120}))
function run(args,code=0,attempt=false){
 const r=spawnSync(process.execPath,['--import',pathToFileURL(hook).href,'start.mjs',...args],
  {cwd:dir,timeout:120000,windowsHide:true,encoding:'utf8',maxBuffer:262144})
 if(attempt){
  assert.equal(readFileSync(net,'utf8'),'denied')
  unlinkSync(net)
 }else assert(!existsSync(net),'Unexpected network request')
 assert.equal(r.status,code,r.stderr.slice(0,130))
 if(code!==0){
  assert.equal(r.stdout,'')
  assert.doesNotMatch(r.stderr,/file:\/\/|[a-f0-9]{64}|original\.json|Error:|NO PUBLIC REQUESTS|network\.log/i)
  return r.stderr
 }
 return r.stdout
}
test('check all pinned files, validate the same pair twice, never double count',()=>{
 const before=readdirSync(dir)
 const r=JSON.parse(run(['--json']))
 assert.equal(r.source,'sample')
 assert.equal(r.checkedFiles,133)
 assert.equal(r.verified,true)
 assert.equal(r.originalSha256,pin())
 assert.deepEqual(r.readers,['beacon','mcp'])
 assert.deepEqual(r.states,['TASK_STATE_COMPLETED','TASK_STATE_CANCELED'])
 assert.equal(r.signatures,4)
 assert.equal(r.authorization,'none')
 assert.equal(r.distinctTasks,2)
 assert.equal(r.independentOwnerVerified,false)
 assert.equal(r.modelCalls,0)
 assert(!('liveObservation' in r))
 assert.match(run([]),/Offline sample/)
 assert.match(run(['--zh']),/离线样例/)
 assert.match(run(['--help','--zh']),/--check/)
 assert.deepEqual(readdirSync(dir),before)
})
test('a separate digest survives a move and a fresh process',()=>{
 save('trial-copy')
 const args=['--check','trial-copy',pin(),'--json']
 const a=JSON.parse(run(args))
 assert.equal(a.source,'saved')
 assert.equal(a.verified,true)
 assert.equal(a.signatures,4)
 assert(!('liveObservation' in a))
 assert.deepEqual(JSON.parse(run(args)),a)
 assert.doesNotMatch(JSON.stringify(a),/workspace|context|key|messageId|signature":/i)
 run(['--check','trial-copy','0'.repeat(64)],1)
 run(['--check','trial-copy'],1)
})
test('a live flag needs a new local name, and a failed connection does not trigger a retry',()=>{
 for(const n of ['..','C:drive','../trial','./one','a/b','a\\b','NUL','com1','LPT0','a2a','--check','a'.repeat(49)])
  run(['--live',n],1)
 const dest=save('already')
 assert.match(run(['--live','already'],1),/No public trial/)
 for(const file of inputs)assert.deepEqual(readFileSync(join(dest,file)),read(file))
 assert.match(run(['--live','interrupted'],1,true),/no automatic retry/i)
 assert.deepEqual(readdirSync(join(dir,'interrupted')),[])
 run(['--live','interrupted'],1)
})
test('invalid, repeated and mixed options stop before a public request',()=>{
 for(const a of [['--live'],['--operator','--live','new'],['--live','new','--live','new'],
  ['--live','new','--zh','--zh'],['--json','--zh'],['live','new'],['--live','new','extra'],
  ['--check','code','--live'],['--check','zero',pin()+' ']])run(a,1)
 assert(!existsSync(join(dir,'new')))
})
test('missing, oversized, corrupt, additional and linked records are all refused',()=>{
 for(const kind of ['missing','oversize','empty','changed','extra','link','duplicate']){
  const folder=save(kind)
  const file=join(folder,'complete.json')
  if(kind==='missing')unlinkSync(file)
  if(kind==='oversize')writeFileSync(file,Buffer.alloc(32769))
  if(kind==='empty')writeFileSync(file,'')
  if(kind==='changed')writeFileSync(file,read('cancel.json'))
  if(kind==='extra')writeFileSync(join(folder,'extra.txt'),'')
  if(kind==='link')linkSync(file,join(tmp,'hard'))
  if(kind==='duplicate')writeFileSync(file,'{"input":null,'+read('complete.json').subarray(1).toString())
  run(['--check',kind,pin()],1)
 }
})
test('a changed manifest, client, example or operator file stops before opening a trial',()=>{
 for(const name of ['BUNDLED.sha256','assistant/agent-link-mcp.mjs','beacon/task-issuer.json',
  'beacon/task.mjs','beacon/sample-tasks/cancel.json','operator/pilot/worker.mjs','a2a/first52/__init__.py']){
  const p=join(dir,name)
  const prior=readFileSync(p)
  try{
   writeFileSync(p,'untrusted change')
   assert.match(run(['--live','untouched'],1),/Kit changed/)
   assert(!existsSync(join(dir,'untouched')))
  }finally{writeFileSync(p,prior)}
 }
})
test('local operator exercise records two completions, one cancellation and one withdrawn visit',()=>{
 const r=JSON.parse(run(['--json','--operator']))
 assert.equal(r.independentOperatorConfirmed,false)
 assert.equal(r.workAuthorized,false)
 assert.deepEqual(r.signedRecords.map(x=>x.status),['complete','complete','cancelled','closed'])
 assert.deepEqual(r.localObservations.map(x=>x.requests),[2,2,2,0])
})
