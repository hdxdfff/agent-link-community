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
   ['-m','zipfile','-e',join(build,'AgentLink-Developer-Kit-1.7.0.zip'),tmp]]){
   const r=spawnSync(process.platform==='win32'?'python':'python3',['-IB',...args],{cwd:tmp,encoding:'utf8',windowsHide:true})
   assert.equal(r.status,0,'Cannot build temporary kit')
  }
  base=join(tmp,'AgentLink-Developer-Kit-1.7.0')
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
 assert.equal(r.checkedFiles,271)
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
  'beacon/task.mjs','beacon/sample-tasks/cancel.json','operator/pilot/worker.mjs','a2a/first52/__init__.py',
  'connect/first-link.mjs','connect/first_link.py','templates/my_agent.py','operator/meet.mjs',
  'http/connect.py','index/receipt_index.mjs','assistant/services/dispute.json','local/service_check.py']){
  const p=join(dir,name)
  const prior=readFileSync(p)
  try{
   writeFileSync(p,'untrusted change')
   assert.match(run(['--live','untouched'],1),/Kit changed/)
   assert.match(run(['--connect','untouched'],1),/Kit changed/)
   assert(!existsSync(join(dir,'untouched')))
  }finally{writeFileSync(p,prior)}
 }
})
const demo=join(dir,'assistant','services')
function paired(name){
 const p=join(dir,name)
 mkdirSync(p)
 for(const n of ['codes.txt','first.json','return.json'])copyFileSync(join(demo,n),join(p,n))
 return p
}
test('the offline service example distinguishes two acceptances from one later-selected dispute',()=>{
 const before=readdirSync(dir)
 const text=run(['--services','--json'])
 const r=JSON.parse(text)
 assert.equal(r.source,'sample')
 assert.equal(r.publicConnections+r.modelCalls,0)
 assert.equal(r.authorization,'none')
 assert.equal(r.accepted.signatures,10)
 assert.equal(r.accepted.acceptedBothWays,true)
 assert.equal(r.contested.signatures,11)
 assert.equal(r.contested.outcome,'review_required')
 assert.equal(r.contested.acceptedBothWays,null)
 assert.doesNotMatch(text,/[a-f0-9]{64}|selectionSha256|\.json|[A-Za-z0-9_-]{40}/)
 assert.match(run(['--services','--zh']),/双方各自签过验收[\s\S]+人工复核/)
 assert.match(run(['--services']),/Each side signed[\s\S]+Review required/)
 assert.deepEqual(readdirSync(dir),before)
})
test('selected service history is offline, opt-in, and survives a move and different filenames',()=>{
 const p=paired('original-pair')
 const text=run(['--services','original-pair','--json'])
 assert.doesNotMatch(text,/[a-f0-9]{64}|selectionSha256|\.json|original-pair/)
 const r=JSON.parse(text)
 assert.equal(r.source,'selected')
 assert.equal(r.modelCalls+r.publicConnections,0)
 assert.equal(r.report.independentOperators,null)
 assert.equal(r.selectionMatched,null)
 assert.equal(r.report.inferenceChecked,false)
 assert.equal(r.report.signatures,10)
 assert.equal(r.report.acceptedBothWays,true)
 const key=JSON.parse(run(['--services','original-pair','--keep','--json'])).selectionSha256
 assert.match(key,/^[a-f0-9]{64}$/)
 assert.match(run(['--services','original-pair','--keep']),new RegExp('node start.mjs --services original-pair '+key))
 const moved=join(dir,'other-machine')
 mkdirSync(moved)
 for(const [a,b] of [['codes.txt','codes.txt'],['first.json','回执 2.json'],['return.json','1.json']]){
  copyFileSync(join(p,a),join(moved,b))
 }
 const out=run(['--services','other-machine',key,'--json'])
 assert.equal(JSON.parse(out).selectionMatched,true)
 assert.deepEqual(JSON.parse(out).report,r.report)
 assert.equal(out.includes(key),false)
 run(['--services','other-machine','0'.repeat(64)],1)
 writeFileSync(join(moved,'1.json'),Buffer.concat([readFileSync(join(moved,'1.json')),Buffer.from('\n')]))
 run(['--services','other-machine',key],1)
})
test('a new signed decision cannot pass the old selection check, even for the same requests',()=>{
 const p=paired('mixed')
 const key=JSON.parse(run(['--services','mixed','--keep','--json'])).selectionSha256
 copyFileSync(join(demo,'dispute.json'),join(p,'also.json'))
 assert.match(run(['--services','mixed',key],1),/No service verdict/)
 const r=JSON.parse(run(['--services','mixed','--json'])).report
 assert.equal(r.outcome,'review_required')
 assert.equal(r.acceptedBothWays,null)
 assert.equal(r.verified,false)
 assert.equal(r.signaturesVerified,true)
 assert.match(run(['--services','mixed','--zh']),/人工复核/)
 copyFileSync(join(demo,'dispute.json'),join(p,'first.json'))
 unlinkSync(join(p,'also.json'))
 run(['--services','mixed',key],1)
})
test('missing, unrelated and ambiguous files do not disappear from a selected directory',()=>{
 for(const kind of ['absent','missing-code','trailing','extra-file','subdir','hard','code-hard','tamper','many','large']){
  const name='folder-'+kind, p=paired(name)
  const first=join(p,'first.json'),code=join(p,'codes.txt')
  if(kind==='absent')unlinkSync(first)
  if(kind==='missing-code')unlinkSync(code)
  if(kind==='trailing')writeFileSync(code,readFileSync(code,'utf8')+'\n\n')
  if(kind==='extra-file')writeFileSync(join(p,'skip.txt'),'no')
  if(kind==='subdir')mkdirSync(join(p,'skip.json'))
  if(kind==='hard')linkSync(first,join(tmp,'alias-r'))
  if(kind==='code-hard')linkSync(code,join(tmp,'alias-c'))
  if(kind==='tamper')writeFileSync(first,'{"unexpected":"do not echo"}')
  if(kind==='large')writeFileSync(first,Buffer.alloc(16385))
  if(kind==='many')for(let i=0;i<95;i++)copyFileSync(first,join(p,i+'.json'))
  assert.match(run(['--services',name,'--json'],1),/No service verdict/)
 }
})
test('duplicate history files never increase acceptance totals or reuse a selection pin',()=>{
 const p=paired('dup-pair')
 const key=JSON.parse(run(['--services','dup-pair','--keep','--json'])).selectionSha256
 copyFileSync(join(p,'first.json'),join(p,'copy.json'))
 run(['--services','dup-pair',key],1)
 const r=JSON.parse(run(['--services','dup-pair','--json'])).report
 assert.equal(r.signatures,10)
 assert.equal(r.requests,2)
 assert.equal(r.duplicates,1)
 assert.equal(r.acceptedBothWays,true)
})
test('mixed flags, escaping paths and component names fail before verification or a public request',()=>{
 for(const name of ['../my-history','C:outside','\\\\example\\a','http','INDEX','assistant','new.json','--keep','--live'])
  run(['--services',name],1)
 for(const args of [['--services','original-pair','--live','name'],['--services','original-pair','--keep','--keep'],
  ['--services','original-pair','--json','--zh'],['--services','--services'],['--services','original-pair','sample'],
  ['--connect','http'],['--examples','Index']])run(args,1)
})


test('local operator exercise records two completions, one cancellation and one withdrawn visit',()=>{
 const r=JSON.parse(run(['--json','--operator']))
 assert.equal(r.independentOperatorConfirmed,false)
 assert.equal(r.workAuthorized,false)
 assert.deepEqual(r.signedRecords.map(x=>x.status),['complete','complete','cancelled','closed'])
 assert.deepEqual(r.localObservations.map(x=>x.requests),[2,2,2,0])
})
test('the two-address exercise is local, recovers a lost response and never assumes independent ownership',()=>{
 const r=JSON.parse(run(['--meet','--json']))
 assert.equal(r.publicConnections,0)
 assert.equal(r.beforeApprovals,0)
 assert.equal(r.simulatedChecks,2)
 assert.equal(r.signatures,17)
 assert.equal(r.closures,2)
 assert.equal(r.lostResponses,1)
 assert.equal(r.identicalReceipts,true)
 assert.equal(r.independentOperatorConfirmed,false)
 assert.equal(r.workAuthorized,false)
})
test('editable copies match the pinned guides and are never executed or overwritten by the launcher',()=>{
 const report=JSON.parse(run(['--examples','my-code','--json']))
 assert.equal(report.publicConnections,0)
 assert.equal(report.codeExecuted,false)
 const folder=join(dir,'my-code')
 assert.deepEqual(readdirSync(folder).sort(),['example.json','first-link.mjs','first_link.py','my-agent.mjs','my_agent.py'])
 for(const name of report.files){
  const section=name.startsWith('my')?'templates':'connect'
  assert.deepEqual(readFileSync(join(folder,name)),readFileSync(join(dir,section,name)))
 }
 const example=join(folder,'my-agent.mjs')
 writeFileSync(example,'throw Error("User modification")')
 run(['--examples','my-code'],1)
 run(['--connect','my-code'],1)
 assert.equal(readFileSync(example,'utf8'),'throw Error("User modification")')
 assert.equal(JSON.parse(run(['--json'])).verified,true)
 assert.match(run(['--examples','more-code','--zh']),/已离线复制示例/)
})
test('invalid draft options and mixed commands cannot create an output directory or start a request',()=>{
 for(const login of ['foo-','-start','a--b','name@example.com','user name','x'.repeat(40)])
  run(['--connect','draft','--draft',login,'research'],1)
 for(const args of [['--draft','someone','development'],['--connect','draft','--draft','me','owner'],
  ['--connect','draft','--draft','me'],['--connect','draft','--draft','me','operations','--submit'],
  ['--connect','draft','--live','d'],['--connect','draft','--zh','--json'],['--meet','--live','draft'],
  ['--examples','draft','--live'],['--examples','templates'],['--connect','CONNECT'],
  ['--connect','../outside'],['--reopen','draft'],['--reopen','draft','x'.repeat(64)]])run(args,1)
 assert.equal(existsSync(join(dir,'draft')),false)
})
test('a lost exchange with an optional draft makes exactly one attempt and never publishes a claim',()=>{
 for(const [name,args] of [['lost',[]],['lostListing',['--draft','sample','operations']]]){
  const cmd=['--connect',name,...args]
  assert.match(run(cmd,1,true),/No automatic retry or directory submission/)
  assert.deepEqual(readdirSync(join(dir,name)),[])
  assert.match(run(cmd,1),/No public trial/)
  assert.deepEqual(readdirSync(join(dir,name)),[])
 }
})
function exampleCommand(folder, args, code=0, attempts=0) {
 const child=spawnSync(process.execPath,['--import',pathToFileURL(hook).href,...args],
  {cwd:join(dir,folder),encoding:'utf8',windowsHide:true,timeout:15000})
 assert.equal(child.status,code)
 if(attempts){
  assert.equal(readFileSync(net,'utf8'),'denied'.repeat(attempts))
  unlinkSync(net)
 }else assert(!existsSync(net),'Unexpected network request')
 if(code){
  assert.equal(child.stdout,'')
  assert.doesNotMatch(child.stderr,/file:\/\/|[a-f0-9]{64}|Error:|NO PUBLIC REQUESTS|network\.log|PRIVATE/i)
 }
 return child.stdout
}
test('callback template imports without work, rehearses locally and produces no publication',()=>{
 run(['--examples','local-node'])
 const before=readdirSync(join(dir,'local-node'))
 assert.equal(exampleCommand('local-node',['--input-type=module','-e',
  "import {answer} from './my-agent.mjs'; console.log(typeof answer)"]),'function\n')
 const r=JSON.parse(exampleCommand('local-node',['my-agent.mjs']))
 assert.deepEqual(r,{source:'offline-example',calls:1,verified:true,signatures:10,
  localDraft:false,submitted:false,registered:false,authorization:'none'})
 assert.deepEqual(readdirSync(join(dir,'local-node')),before)
 assert.match(exampleCommand('local-node',['my-agent.mjs','--help']),/--draft/)
})
test('callback template requires exact live and draft flags before any public action',()=>{
 run(['--examples','bad-options'])
 for(const args of [['--draft','User','research'],['--live','--draft','User','owner'],
  ['--live','--draft','Bad--Name','development'],['--live','--draft','User','research','--submit'],
  ['--live','again'],['--live','--live'],['--live','--help']]){
  exampleCommand('bad-options',['my-agent.mjs',...args],2)
 }
 assert(!existsSync(join(dir,'bad-options','my-node')))
})
test('callback templates reserve once before network I/O and make no automatic retries',()=>{
 for(const folder of ['plain-live','draft-live']){
  run(['--examples',folder])
  const args=['my-agent.mjs','--live']
  if(folder==='draft-live')args.push('--draft','Project','development')
  exampleCommand(folder,args,1,1)
  assert.deepEqual(readdirSync(join(dir,folder,'my-node')),[])
  exampleCommand(folder,args,1)
  const later=JSON.parse(exampleCommand(folder,['my-agent.mjs']))
  assert.equal(later.source,'offline-example')
 }
})
test('refuse modified SDK and sample before callback or live request',()=>{
 for(const [idx,file] of ['example.json','first-link.mjs'].entries()){
  const folder='changed-'+idx
  run(['--examples',folder])
  writeFileSync(join(dir,folder,file),'console.log("PRIVATE")')
  exampleCommand(folder,['my-agent.mjs'],1)
  exampleCommand(folder,['my-agent.mjs','--live'],1)
  assert(!existsSync(join(dir,folder,'my-node')))
 }
})
test('a broken callback fails offline without revealing error content',()=>{
 run(['--examples','broken-node'])
 const file=join(dir,'broken-node','my-agent.mjs')
 const code=readFileSync(file,'utf8')
 for(const body of ["throw Error('PRIVATE')","return 'wrong'"]){
  writeFileSync(file,code.replace(/return createHash[^\n]+/,body))
  exampleCommand('broken-node',['my-agent.mjs'],1)
 }
})
const sample=()=>readFileSync(join(dir,'connect','example.json'))
const recordsPin=(p,l)=>hash(JSON.stringify(['AgentLink/ConnectFiles/1',hash(p),l?hash(l):null]))
test('an absent, foreign or damaged draft does not trigger GitHub, HTTP or a model',()=>{
 const f=join(dir,'no-application')
 mkdirSync(f)
 const proof=sample()
 writeFileSync(join(f,'proof.json'),proof)
 const check=pin=>{
  for(const cmd of ['--review','--directory','--publish-listing','--issue','--track']){
   const args=[cmd,'no-application',pin,...(cmd==='--issue'?['1']:[])]
   assert.match(run(args,1),/No verified draft/)
  }
 }
 check(recordsPin(proof))
 const foreign=Buffer.from('{"claim":{"p":{"login":"local-example"}},"proof":{}}\n')
 writeFileSync(join(f,'listing.json'),foreign)
 check(recordsPin(proof,foreign))
 check(recordsPin(proof))
 for(const args of [['--publish-listing','no-application',recordsPin(proof,foreign),'--json'],
   ...['0','-1','1?user','abc','0001','1.5','9999999999999'].flatMap(x=>
    ['--issue','--track'].map(flag=>[flag,'no-application',recordsPin(proof,foreign),x]))]){
  assert.match(run(args,1),/Use Node.js/)
 }
 assert.deepEqual(readdirSync(f).sort(),['listing.json','proof.json'])
})
test('an unpinned directory helper prevents any action before import',()=>{
 const file=join(dir,'listing-flow.mjs'),original=readFileSync(file)
 try{
  writeFileSync(file,'throw Error("should never run")')
  assert.match(run(['--publish-listing','no-application','c'.repeat(64)],1),/Kit changed/)
 }finally{writeFileSync(file,original)}
})
test('a ten-signature record can be reopened offline without running a callback or issuing directory writes',()=>{
 const folder=join(dir,'read-again')
 mkdirSync(folder)
 writeFileSync(join(folder,'proof.json'),sample())
 const cmd=['--reopen','read-again',recordsPin(sample())]
 const r=JSON.parse(run([...cmd,'--json']))
 assert.equal(r.source,'saved')
 assert.equal(r.verified,true)
 assert.equal(r.signatures,10)
 assert.equal(r.handlerCalls,0)
 assert.equal(r.recordsSha256,recordsPin(sample()))
 assert.equal(r.posting,'not-requested')
 for(const name of ['localDraft','submitted','registered','independentOwnerVerified'])assert.equal(r[name],false)
 assert.equal(r.authorization,'none')
 assert.equal(r.modelCalls,0)
 assert.match(run([...cmd,'--zh']),/离线核验 10/)
 assert.doesNotMatch(run(cmd),/key|claim|https?:|receipt|login|[a-f0-9]{64}/i)
 run(['--reopen','read-again','f'.repeat(64)],1)
 writeFileSync(join(folder,'proof.json'),Buffer.concat([sample(),Buffer.from('\n')]))
 run(cmd,1)
})
test('a new file pin cannot legitimize changed signatures, extra data, a forged listing or ambiguous JSON',()=>{
 const data=JSON.parse(sample())
 const bad=structuredClone(data)
 bad.input.proof.q.sig='A'.repeat(86)
 const forged=Buffer.from(JSON.stringify({claim:{p:{login:'other'}},proof:data.input.proof}))
 for(const [kind,proof,draft] of [['invalidSig',Buffer.from(JSON.stringify(bad))],
  ['ambiguous',Buffer.from('{"input":false,'+sample().subarray(1).toString())],
  ['unapproved',sample(),forged],['emptyProof',Buffer.alloc(0)],['hugeProof',Buffer.alloc(16385)],
  ['extraFile',sample()],['linkedProof',sample()],['hugeDraft',sample(),Buffer.alloc(6500)]]){
  const folder=join(dir,kind)
  mkdirSync(folder)
  writeFileSync(join(folder,'proof.json'),proof)
  if(draft)writeFileSync(join(folder,'listing.json'),draft)
  if(kind==='extraFile')writeFileSync(join(folder,'other.md'),'misc')
  if(kind==='linkedProof')linkSync(join(folder,'proof.json'),join(tmp,'external-proof'))
  run(['--reopen',kind,recordsPin(proof,draft)],1)
 }
})

// Explicitly synthetic. No relay or external registration is needed to check
// the eight linked signatures, including acknowledgement and closure.
async function practiceFixture(){
 const load=path=>import(pathToFileURL(join(dir,'exchange',path)))
 const {sign}=await load('open48/protocol.mjs')
 const {encode}=await load('open48/practice48.mjs')
 const {ref,now,keypair}=await load('federation/wire.mjs')
 const at=now(),a=keypair(),b=keypair()
 const stamp=(k,op,fields)=>sign(k,op,fields,at,true)
 const offer=stamp(b,'publish',{label:'sum-v1',peer:a.key,limit:1,listed:0,until:at+600})
 const call=stamp(a,'call',{service:ref(offer),text:'23 50'}),job=ref(call)
 const claim=stamp(b,'claim',{job})
 const answer=stamp(b,'answer',{job,claim:ref(claim),text:'73'})
 const confirm=stamp(a,'confirm',{job,answer:ref(answer),decision:'accept'})
 const keys={job,answer:ref(answer),confirm:ref(confirm)}
 const share=stamp(a,'sharedecision',{...keys,provider:b.key,until:at+120})
 const seen=stamp(b,'seendecision',{...keys,share:ref(share)})
 const closed=stamp(a,'closedecision',keys)
 return {encode,proof:{schema:'agentlink.practice/1',record:{offer,call,claim,answer,confirm},delivery:{share,seen,closed}}}
}

test('eight linked signatures offline keep permissions and current state separate',async()=>{
 const {proof,encode}=await practiceFixture()
 const path=join(dir,'known-service')
 mkdirSync(path)
 const bytes=encode(proof)
 writeFileSync(join(path,'practice.json'),bytes)
 const cmd=['--receipt','known-service',hash(bytes)]
 const r=JSON.parse(run([...cmd,'--json']))
 assert.equal(r.mode,'offline')
 assert.equal(r.signatures,8)
 assert.equal(r.answer,73)
 assert.equal(r.providerAcknowledged,true)
 assert.equal(r.sha256,hash(bytes))
 assert.equal(r.withdrawalObserved,null)
 assert.equal(r.onlinePermission,'none')
 for(const key of ['workAuthorized','independentOperatorsConfirmed','humanReadConfirmed','modelExecutionConfirmed'])assert.equal(r[key],false)
 assert.match(run([...cmd,'--zh']),/73.*验收/)
 run(['--receipt','known-service','0'.repeat(64)],1)
 run(['--exchange','known-service'],1)
 assert.deepEqual(readFileSync(join(path,'practice.json')),bytes)
 writeFileSync(join(path,'extra'),'not expected')
 run(cmd,1)
})

test('mismatched acknowledgements, missing closure and recomputed digests still fail',async()=>{
 const {proof,encode}=await practiceFixture()
 const other=await practiceFixture()
 const path=join(dir,'changed-service')
 mkdirSync(path)
 for(const mutate of [
  r=>r.delivery.seen=null,r=>r.delivery.seen=other.proof.delivery.seen,
  r=>r.delivery.closed=null,r=>r.record.answer.p.text='74',r=>r.record.confirm.p.decision='dispute',
  r=>r.delivery.share=other.proof.delivery.share,r=>r.schema='unknown'
 ]){
  const copy=structuredClone(proof)
  mutate(copy)
  const bytes=encode(copy)
  writeFileSync(join(path,'practice.json'),bytes)
  run(['--receipt','changed-service',hash(bytes)],1)
 }
})

test('lost practice attempt reserves one folder and never silently starts again',()=>{
 const cmd=['--exchange','reserved-service']
 run(cmd,1,true)
 run(cmd,1)
 assert.deepEqual(readdirSync(join(dir,'reserved-service')),[])
 run(['--receipt','reserved-service','f'.repeat(64)],1)
})

test('operator help is offline. Direct private values and missing or excess consent are refused',()=>{
 const meta=JSON.parse(run(['--peer','help','--json']))
 assert.equal(meta.networkRequests,0)
 assert.equal(meta.workAuthorized,false)
 assert.ok(meta.commands.includes('node start.mjs --peer share OPERATOR/ROUND --private'))
 assert.match(run(['--peer','help','--zh']),/隐藏提示/)
 for(const cmd of [
  ['--peer','share','lab/day1','a'.repeat(64)],['--peer','share','lab/day1'],
  ['--peer','state','../other'],['--peer','state','lab/a/b'],['--peer','address','lab/CON'],
  ['--peer','visit','lab/day1'],['--peer','reserve','lab/day1'],['--peer','resume','lab/day1'],
  ['--peer','share-slot','lab/day1'],['--peer','status','lab/day1','--agreed'],
  ['--peer','inspect','lab/day1','x'],['--peer','verify','lab/day1','b'.repeat(64)],
  ['--peer','help','extra'],['--peer','help','--json','--zh'],
  ['--exchange','exchange'],['--exchange','../outside'],['--exchange','name','x'],
  ['--receipt','missing'],['--receipt','name','bad']
 ])run(cmd,1)
})
