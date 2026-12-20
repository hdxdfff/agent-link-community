import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs'

// This harness starts a fresh client and two fresh Trial instances for every
// command, preserving only SQLite and the CLI's private files between steps.
const cli=fileURLToPath(new URL('./cli.mjs',import.meta.url))
function offline(t){
 const root=mkdtempSync(join(tmpdir(),'al-appointment-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 // All simulated relays and their CLI processes share one test clock.
 // Boundary cases below move it explicitly, including a backwards step.
 writeFileSync(join(root,'clock.in'),String(Math.floor(Date.now()/1000)))
 const boot=join(root,'isolated.mjs')
 const source=[
  "import {DatabaseSync} from 'node:sqlite'",
  "import {readFileSync,appendFileSync,existsSync} from 'node:fs'",
  "if(existsSync('clock.in')){const ms=1000*Number(readFileSync('clock.in','utf8'));Date.now=()=>ms}",
  "import assert from 'node:assert/strict'",
  'import {Trial} from '+JSON.stringify(new URL('./worker.mjs',import.meta.url).href),
  "const phases=['left','right'],parse=JSON.parse,nodes=[]",
  "const read=p=>parse(readFileSync(p+'/node.json','utf8'))",
  "const pair=phases.map(read)",
  "const origins=pair.map(n=>'https://'+n.script+'.appointment-test.workers.dev')",
  "function deliver(url,init){",
  " const i=origins.indexOf(new URL(url).origin)",
  " assert(i===0||i===1)",
  " if(url.endsWith('/hop'))appendFileSync('hops.log',parse(init.body).p.mode+'\\n')",
  " const response=nodes[i].fetch(new Request(url,init))",
  " if(i===1&&url.endsWith('/hop')&&parse(init.body).p.mode==='ack'&&existsSync('crash.in')){",
  "  return response.then(r=>{assert(r.ok);process.exit(72)})",
  " }",
  " return response",
  "}",
  "for(const [i,n] of pair.entries()){",
  " const db=new DatabaseSync(phases[i]+'.sqlite')",
  " const storage={sql:{exec:(s,...a)=>({toArray:()=>db.prepare(s).all(...a)})}}",
  " const env={NAME:n.name,SCRIPT:n.script,OWNER:n.owner,TEST_URL:origins[1-i],TEST_PEER:{fetch:deliver}}",
  " nodes.push(new Trial({storage},env))",
  "}",
  "globalThis.fetch=deliver"
 ].join('\n')
 writeFileSync(boot,source,{flag:'wx',mode:0o600})
 function call(args,expected=0){
  const options=['init','history'].includes(args[0])?[]:['--import',pathToFileURL(boot).href]
  const p=spawnSync(process.execPath,[...options,cli,...args],{cwd:root,encoding:'utf8',timeout:15000})
  assert.equal(p.status,expected,args[0]+' '+p.stderr)
  if(p.status===0)return JSON.parse(p.stdout)
  return p.stderr
 }
 const options=['left','right'].map(name=>call(['init',name,name]))
 const origins=options.map(n=>'https://'+n.script+'.appointment-test.workers.dev')
 return {root,call,origins,
  at:second=>{assert(Number.isSafeInteger(second));writeFileSync(join(root,'clock.in'),String(second))},
  read:p=>JSON.parse(readFileSync(join(root,p),'utf8')),
  count:()=>existsSync(join(root,'hops.log'))?readFileSync(join(root,'hops.log'),'utf8').split('\n').filter(s=>s==='ask').length:0}
}
function arrange(w){
 const {origins,call}=w
 const l='left/case',r='right/case'
 call(['offer-wait',l,origins[0],'13'],1)
 call(['offer-wait',l,origins[0],'2'])
 call(['offer-visit',r,origins[1]])
 const host=call(['review',l,r+'/offer.json'])
 const guest=call(['review',r,l+'/offer.json'])
 assert.equal(host.role,'reserve')
 assert.equal(guest.role,'visit')
 assert.equal(host.code,guest.code)
 assert.equal(guest.waitHours,2)
 const code=guest.code
 call(['run',l,code],1)
 call(['reserve',r,code],1)
 const v=call(['reserve',l,code])
 assert.equal(v.phase,'reserved')
 assert.equal(v.workAuthorized,false)
 assert.equal(v.share,'slot.json')
 const slot=l+'/slot.json'
 const note=call(['inspect',r,slot])
 assert.equal(note.liveStatusChecked,false)
 assert.equal(note.granted,false)
 assert(note.secondsRemaining>7000)
 assert(!existsSync(join(w.root,r,'approval.json')))
 assert(!/secret|private|password/.test(JSON.stringify(w.read(slot))))
 assert.equal(w.count(),0)
 return {l,r,code,slot}
}
test('separate operator CLI processes preserve the full live state and both verify one receipt offline',t=>{
 const w=offline(t),{l,r,code,slot}=arrange(w),{call,read}=w
 call(['visit',r,code,slot,'601'],1)
 call(['visit',r,'7'.repeat(64),slot,'45'],1)
 assert(!existsSync(join(w.root,r,'approval.json')))
 const b=call(['visit',r,code,slot,'45'])
 assert.equal(b.phase,'complete')
 assert.equal(b.bothClosuresVerified,true)
 assert.equal(b.receipt,'receipt.json')
 const a=call(['status',l])
 assert.equal(a.transcript,b.transcript)
 assert.equal(a.bothClosuresVerified,true)
 assert.deepEqual(read(l+'/receipt.json'),read(r+'/receipt.json'))
 assert(!/secret|private|password/.test(JSON.stringify(read(r+'/receipt.json'))))
 const output=call(['receipt',r+'/receipt.json',code])
 assert.equal(output.activeSeconds,45)
 assert.equal(output.signatures,17)
 assert.equal(output.summary,a.transcript)
 assert.equal(output.closures,2)
 assert.equal(output.independentOperatorConfirmed,false)
 const standalone=fileURLToPath(new URL('../quick/cli.mjs',import.meta.url))
 const args=[standalone,'verify-appointment',join(w.root,r,'receipt.json')]
 const run=key=>spawnSync(process.execPath,[...args,key],{cwd:w.root,encoding:'utf8',timeout:15000})
 const pass=run(code)
 assert.equal(pass.status,0)
 assert.deepEqual(JSON.parse(pass.stdout),output)
 const denied=run('f'.repeat(64))
 assert.equal(denied.status,1)
 assert.match(denied.stderr,/offline verification/)
 assert.equal(call(['verify',l+'/record.json',r+'/record.json',code]).summary,output.summary)
 call(['receipt',r+'/receipt.json','0'.repeat(64)],1)
 call(['reserve',l,code],1)
 call(['visit',r,code,slot],1)
 assert.equal(call(['collect',r]).transcript,output.summary)
 assert.equal(w.count(),2)
})
test('the CLI can revoke an approved slot and preserves its tombstone across restart',t=>{
 const w=offline(t),{l,slot,r,code}=arrange(w)
 assert.equal(w.call(['close',l]).phase,'closed')
 assert.equal(w.call(['status',l]).nodeClosureVerified,true)
 w.call(['resume',l],1)
 assert.equal(w.call(['inspect',r,slot]).liveStatusChecked,false)
 assert.match(w.call(['visit',r,code,slot,'45'],2),/Unpaired visitor closed/)
 assert.equal(w.call(['status',r]).phase,'closed')
 assert.equal(w.read(r+'/closure.json').closed.p.state,'closed')
 assert(!existsSync(join(w.root,r,'record.json')))
 w.call(['resume',r],1)
 assert.equal(w.count(),0)
})

test('restarting with a clock earlier than the signed slot cannot create visitor approval',t=>{
 const w=offline(t),{slot,r,code}=arrange(w)
 const {at,until}=w.read(slot).slot.p
 for(const instant of [at-1,until-29,until]){
  w.at(instant)
  assert.match(w.call(['visit',r,code,slot,'45'],1),/Approval window closed/)
  assert(!existsSync(join(w.root,r,'approval.json')))
  assert.equal(w.count(),0)
 }
})
test('a late visitor is clipped to exactly the last 30 seconds and archived verification survives expiry',t=>{
 const w=offline(t),{slot,l,r,code}=arrange(w)
 const {until}=w.read(slot).slot.p
 w.at(until-30)
 const b=w.call(['visit',r,code,slot,'45'])
 assert.equal(b.phase,'complete')
 assert.equal(w.count(),2)
 const {owner}=w.read(r+'/approval.json')
 assert.equal(owner.p.at,until-30)
 assert.equal(owner.p.until,until)
 w.at(until+1)
 const closed=w.call(['status',l])
 assert.equal(closed.phase,'complete')
 const verified=w.call(['receipt',r+'/receipt.json',code])
 assert.equal(verified.activeSeconds,30)
 assert.equal(verified.signatures,17)
 assert.equal(verified.independentOperatorConfirmed,false)
 assert.equal(w.count(),2)
})

for(const stop of [false,true])test('CLI crash after visitor stores final ack, host '+(stop?'cancels':'stays active'),t=>{
 const w=offline(t),{l,r,code,slot}=arrange(w),{call,root,read}=w
 writeFileSync(join(root,'crash.in'),'drop-after-store')
 call(['visit',r,code,slot,'180'],72)
 const hops=()=>readFileSync(join(root,'hops.log'),'utf8').trim().split('\n')
 const exchanges=()=>hops().filter(x=>x==='ask'||x==='ack')
 assert.deepEqual(exchanges(),['ask','ack','ask','ack'])
 assert.equal(call(['status',l]).phase,'active')
 if(stop)assert.equal(call(['close',l]).phase,'closed')
 const b=call(['status',r])
 assert.equal(b.phase,'complete')
 assert.equal(b.bothClosuresVerified,false)
 const record=r+'/record.json'
 assert.equal(read(record).closed.p.summary,b.transcript)
 if(!stop){
  call(['history',l,record,code],1)
  const c=call(['collect',r])
  assert.equal(c.bothClosuresVerified,true)
  assert.equal(call(['status',l]).bothClosuresVerified,true)
  assert.equal(call(['collect',r]).transcript,c.transcript)
  assert.equal(hops().filter(x=>x==='closed').length,1)
  call(['history',l,record,code],1)
 }else{
  const before=hops()
  const note=call(['history',l,record,code])
  assert.equal(note.peerTranscript,b.transcript)
  assert.equal(note.phase,'closed')
  assert.equal(note.status,'cancelled')
  assert.equal(note.history,'peer-confirmed')
  assert.equal(note.workAuthorized,false)
  assert.deepEqual(call(['history',l,record,code]),note)
  assert.equal(call(['status',l]).phase,'closed')
  assert.deepEqual(hops(),before)
  assert(!existsSync(join(root,l,'record.json')))
  assert(!existsSync(join(root,l,'receipt.json')))
  call(['resume',l],1)
 }
 assert.deepEqual(exchanges(),['ask','ack','ask','ack'])
})
