import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mkdtempSync,existsSync,rmSync,readFileSync,writeFileSync,renameSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {privateLines} from '../private-input.mjs'
import {localPair} from './local.mjs'

const x='5a'.repeat(32)
const rows=(...bytes)=>Readable.from(bytes,{objectMode:false})
function terminal(...chunks){
 const tty=rows(...chunks)
 const states=[]
 tty.isTTY=true
 tty.setRawMode=flag=>{tty.isRaw=flag;states.push(flag)}
 return {tty,states}
}
test('hidden pipe accepts one exact ASCII code, CRLF and chunked input only',async()=>{
 for(const end of ['','\n','\r\n']){
  assert.deepEqual(await privateLines(['code'],false,rows(x.slice(0,20),x.slice(20),end)),[x])
 }
 for(const wrong of ['',x+'\r',x+' ',x+'\n\n',x+'\n'+x,' '+x,'\uFEFF'+x,x.toUpperCase(),x.slice(1),'b'.repeat(1024),Buffer.alloc(64,0xb2)]){
  await assert.rejects(privateLines(['code'],true,rows(wrong)))
 }
 await assert.rejects(privateLines(['address'],true,rows('a'.repeat(236))))
 await assert.rejects(privateLines(['address'],false,rows('two lines\nok')))
 await assert.rejects(privateLines(['unexpected'],false,rows(x)))
})
test('raw terminal hides input before prompting and restores mode on enter, EOF or cancel',async()=>{
 for(const lines of [[x+'\r\n'],['a\b'+x+'\r'],[x+'\n'],[x.slice(0,12),x.slice(12),'\r']]){
  const {tty,states}=terminal(...lines)
  const prompts=[]
  assert.deepEqual(await privateLines(['code'],true,tty,s=>{assert.ok(tty.isRaw);prompts.push(s)}),[x])
  assert.deepEqual(states,[true,false])
  assert.ok(prompts.length===1&&prompts[0].includes('隐藏')&&!prompts[0].includes(x))
 }
 const {tty,states}=terminal(x+'\r\n'+'b'.repeat(105)+'\r\n')
 assert.deepEqual(await privateLines(['code','reply'],false,tty,()=>{}),[x,'b'.repeat(105)])
 assert.deepEqual(states,[true,false])
 for(const line of [x,x+'\x03',x+'\x04',x+'\x1b',x+'x',x+'\nextra\n','\n',x+'\x7f\r']){
  const {tty,states}=terminal(line)
  await assert.rejects(privateLines(['code'],false,tty,()=>{}))
  assert.deepEqual(states,[true,false])
 }
})
test('terminal refuses to prompt when the runtime cannot disable echo',async()=>{
 const fake=rows(x+'\r')
 fake.isTTY=true
 fake.setRawMode=()=>{}
 let visible=false
 await assert.rejects(privateLines(['code'],false,fake,()=>{visible=true}))
 assert.equal(visible,false)
})
function pair(t,reverse=false){
 const p=localPair(true)
 t.after(()=>p.dispose())
 const {call,origins}=p
 const i=Number(reverse)
 const [a,b]=reverse?['right/day','left/day']:['left/day','right/day']
 call(['offer-wait',a,origins[i],'2'])
 call(['offer-visit',b,origins[1-i]])
 function meet(op,path,flag='',input,rc=0){
  const args=['meet',op,path,...(flag?[flag]:[]),'--json']
  return call(args,rc,input)
 }
 const one=meet('address',a),two=meet('address',b)
 meet('share',a,'--private',two.address+'\nextra',1)
 assert.equal(existsSync(join(p.root,a,'meeting.json')),false)
 assert.equal(meet('share',a,'--private',two.address+'\r\n').remaining,4)
 assert.equal(meet('share',b,'--private',one.address).remaining,4)
 const host=meet('receive',a),visitor=meet('receive',b)
 assert.ok(host.code===visitor.code&&host.code.length===64)
 return {p,a,b,meet,code:host.code,call}
}
const agreed='--agreed'
test('guided meeting requires a matching original code and fresh consent, visits once, verifies offline',t=>{
 const {p,a,b,meet,code}=pair(t)
 const here=(d,f)=>existsSync(join(p.root,d,f))
 meet('reserve',a,'',code,1)
 meet('reserve',a,agreed,x,1)
 meet('reserve',a,agreed,code+'\n'+x,1)
 meet('reserve',b,agreed,code,1)
 assert.ok(!here(a,'approval.json')&&!here(b,'approval.json'))
 const wait=meet('reserve',a,agreed,code)
 assert.equal(wait.phase,'reserved')
 assert.equal(wait.workAuthorized,false)
 meet('share-slot',a,agreed,x,1)
 assert.equal(meet('slot-status',a).pickupEnabled,false)
 assert.equal(meet('share-slot',a,agreed,code).pickupsRemaining,4)
 meet('fetch-slot',b,'',x,1)
 assert.equal(meet('slot-status',a).pickupsRemaining,4)
 assert.equal(meet('fetch-slot',b,'',code).workAuthorized,false)
 assert.equal(meet('slot-status',a).pickupsRemaining,3)
 meet('inspect',b,'',x,1)
 const checked=meet('inspect',b,'',code)
 assert.ok(checked.signatureVerified&&!checked.granted&&!checked.liveStatusChecked)
 meet('visit',b,'',code,1)
 meet('visit',b,'--private',code,1)
 meet('visit',b,agreed,x,1)
 meet('resume',b,agreed,code,1)
 assert.ok(!here(b,'approval.json')&&p.count()===0)
 const visit=meet('visit',b,agreed,code)
 assert.equal(visit.bothClosuresVerified,true)
 assert.equal(visit.signatures,17)
 assert.equal(p.count(),2)
 const approved=p.read(b+'/approval.json').owner.p
 assert.ok(approved.until-approved.at<=120)
 assert.equal(meet('status',a).bothClosuresVerified,true)
 assert.equal(meet('status',b).bothClosuresVerified,true)
 meet('visit',b,agreed,code,1)
 const before=p.hops()
 for(const dir of [a,b]){
  meet('verify',dir,'',x,1)
  renameSync(join(p.root,dir,'agent.key'),join(p.root,dir,'held.key'))
  const result=meet('verify',dir,'',code)
  assert.ok(result.networkRequests===0&&result.signatures===17&&result.closures===2)
  assert.ok(!result.independentOperatorConfirmed&&!result.workAuthorized)
 }
 assert.deepEqual(before,p.hops())
 assert.equal(p.count(),2)
})
test('a revoked host slot cannot be revived by a guided visit or resume',t=>{
 const {p,a,b,meet,code}=pair(t,true)
 meet('reserve',a,agreed,code)
 meet('share-slot',a,agreed,code)
 meet('fetch-slot',b,'',code)
 assert.equal(meet('close',a).phase,'closed')
 assert.equal(meet('inspect',b,'',code).liveStatusChecked,false)
 meet('visit',b,agreed,code,2)
 assert.equal(meet('status',b).phase,'closed')
 meet('resume',b,agreed,code,1)
 meet('reserve',a,agreed,code,1)
 assert.equal(p.count(),0)
})
test('existing CLI keeps its interface and now also supports private input and redacted status',t=>{
 const {p,a,b,code,call}=pair(t)
 const hidden=(args,rc=0,input=code)=>call(args,rc,input)
 hidden(['reserve',a,'--private','--private'],1)
 hidden(['reserve',a,'--private'],1,x)
 assert.ok(!existsSync(join(p.root,a,'approval.json')))
 assert.equal(hidden(['reserve',a,'--private']).phase,'reserved')
 assert.equal(hidden(['share-slot',a,'--private']).pickupsRemaining,4)
 assert.equal(call(['slot-status',a,'--private']).code,undefined)
 assert.equal(hidden(['fetch-slot',b,'--private']).signatureVerified,true)
 assert.equal(call(['inspect',b,b+'/received-slot.json','--private']).code,undefined)
 assert.equal(hidden(['visit',b,'--private',b+'/received-slot.json','120']).bothClosuresVerified,true)
 assert.equal(call(['status',a,'--private']).code,undefined)
 assert.equal(call(['status',a]).code===code,true)
 assert.equal(hidden(['receipt',a+'/receipt.json','--private']).signatures,17)
 assert.equal(hidden(['verify',a+'/record.json',b+'/record.json','--private']).closures,2)
 assert.equal(p.count(),2)
})
test('guided resume uses the exact saved approval after a lost acknowledgement',t=>{
 const {p,a,b,code,meet}=pair(t)
 meet('reserve',a,agreed,code)
 meet('share-slot',a,agreed,code)
 meet('fetch-slot',b,'',code)
 meet('inspect',b,'',code)
 const fail=join(p.root,'crash.in')
 writeFileSync(fail,'1',{flag:'wx',mode:0o600})
 meet('visit',b,agreed,code,72)
 rmSync(fail)
 const file=join(p.root,b,'approval.json'),prior=readFileSync(file)
 meet('resume',b,'',code,1)
 meet('resume',b,agreed,x,1)
 meet('visit',b,agreed,code,1)
 assert.equal(meet('resume',b,agreed,code).bothClosuresVerified,true)
 assert.equal(meet('status',a).bothClosuresVerified,true)
 assert.ok(prior.equals(readFileSync(file)))
 assert.equal(p.count(),2)
})
test('guided visitor never approves a slot from a different appointment',t=>{
 const {p,a,b,code,meet}=pair(t)
 const other=pair(t,true)
 for(const r of [{a,b,code,meet},other]){
  r.meet('reserve',r.a,agreed,r.code)
  r.meet('share-slot',r.a,agreed,r.code)
  r.meet('fetch-slot',r.b,'',r.code)
 }
 const file='received-slot.json'
 writeFileSync(join(p.root,b,file),readFileSync(join(other.p.root,other.b,file)))
 meet('inspect',b,'',code,1)
 meet('visit',b,agreed,code,1)
 assert.ok(!existsSync(join(p.root,b,'approval.json')))
 assert.equal(p.count()+other.p.count(),0)
})
test('project visit and comparison CLI refuse invalid or extra input without printing it',t=>{
 const dir=mkdtempSync(join(tmpdir(),'agent-private-check-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const app=fileURLToPath(new URL('../hosted/cli.mjs',import.meta.url))
 const paired=fileURLToPath(new URL('../meet-cli.mjs',import.meta.url))
 for(const [entry,args,input] of [
  [app,['approve','missing','--private'],x+'\n'+x],
  [app,['verify','missing','--private','--zh'],x],
  [app,['verify','missing','--private','--json'],x+'\r\n'],
  [paired,['visit','missing','--agreed','--zh'],x+'\nother\n'],
  [paired,['visit','missing','--agreed','--agreed'],x],
  [paired,['reserve','missing','--agreed','--json'],x],
  [paired,['share','missing','--private'],x],
  [paired,['verify','missing','--json'],x],
  [paired,['resume','missing','--agreed'],x]
 ]){
  const child=spawnSync(process.execPath,[entry,...args],{cwd:dir,input,encoding:'utf8',windowsHide:true,timeout:9000})
  assert.equal(child.status,1)
  assert.equal(child.stdout,'')
  assert.ok(!child.stderr.includes(x.slice(0,8)))
 }
 assert.ok(!existsSync(join(dir,'missing')))
})
