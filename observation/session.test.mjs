import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,rmSync} from 'node:fs'
import {create,openTrial,readJson} from '../joint/files.mjs'
import {Relay} from '../mesh/worker.mjs'
import {now,hash,id} from '../mesh/wire.mjs'
import {identity} from '../mesh/agent.mjs'
import {session} from './session.mjs'
import {agreement,reportBytes,assess,signObservation} from './protocol.mjs'
import {observe} from './review.mjs'

function fixture(t){
 const tmp=mkdtempSync(join(tmpdir(),'al-inbox-'))
 t.after(()=>rmSync(tmp,{recursive:true,force:true}))
 const nodes={},pins={}
 for(const name of ['link','summit']){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const store={sql:{exec:(sql,...args)=>({toArray:()=>db.prepare(sql).all(...args)})},getAlarm:async()=>null,setAlarm:async()=>{}}
  const relay=new Relay({storage:store},{SELF:name,PEERS:{}})
  nodes[name]=relay
  pins[name]={key:relay.key.key,url:'https://'+name+'.invalid'}
 }
 for(const [a,b] of [['link','summit'],['summit','link']]){
  nodes[a].peers[b]={...pins[b],binding:b}
  nodes[a].env[b]={fetch:(url,init)=>nodes[b].fetch(new Request(url,init))}
 }
 const a=join(tmp,'a'),b=join(tmp,'b')
 const bytes=Buffer.from('line 1\r\n联合测试 e\u0301\n')
 const p={source:create(a,'summit',pins),destination:create(b,'link',pins),id:id(),
   bytes:bytes.length,sha256:hash(bytes),start:now()-30,end:now()+1200}
 const code=agreement(p,pins)
 const o={a,b,p,code,bytes,nodes,pins,log:[]}
 const transport=async(url,init)=>{
  const home=new URL(url).hostname.split('.')[0],kind=JSON.parse(init.body).p.kind
  o.log.push([home,kind])
  const r=await nodes[home].fetch(new Request(url,init))
  if(kind==='send'&&o.drop===home)throw Error('Reply lost')
  return r
 }
 function call(dir){
  return async(op,...args)=>{
   const box=openTrial(dir)
   try{return await session(dir,box,transport)[op](...args)}
   finally{box.release()}
  }
 }
 return {...Object.assign(o,{A:call(a),B:call(b)}),controls:o}
}
const ready=async({p,A,B,code})=>{
 for(const s of [A,B]){
  assert.equal((await s('review',p)).code,code)
  assert.ok((await s('approve',code)).ready)
 }
}
test('missing acknowledgement, application readback and one entry across cold restarts',async t=>{
 const f=fixture(t),{a,b,A,B,bytes,p,nodes,log}=f
 await ready(f)
 f.controls.drop='summit'
 await assert.rejects(A('send',bytes),/lost/)
 await assert.rejects(A('send',bytes))
 const first=await A('status')
 assert.equal(first.transport,'delivered')
 assert.equal(first.applicationWithoutObservation.outcome,'unknown')
 assert.equal((await B('receive')).observed.count,1)
 const second=await A('status')
 assert.equal(second.transport,'read')
 assert.equal(second.applicationWithoutObservation.action,'check-status')
 assert.equal((await A('receive')).transport,'read')
 assert.equal((await B('status')).transport,'read')
 assert.equal(assess(p).outcome,'unknown')
 const result=readJson(join(a,'observation.json'))
 assert.equal(assess(p,result).action,'do-not-resend')
 assert.deepEqual(result,readJson(join(b,'observation.json')))
 await assert.rejects(B('receive'))
 await assert.rejects(A('send',bytes))
 assert.equal(log.filter(([,k])=>k==='send').length,2)
 const db=new DatabaseSync(join(b,'review.sqlite'),{readOnly:true})
 try{
  const rows=db.prepare('SELECT body FROM inbox').all()
  assert.equal(rows.length,1)
  assert.deepEqual(Buffer.from(rows[0].body),bytes)
 }finally{db.close()}
 for(const s of [A,B]){
  assert.equal((await s('stop')).grant,'closed')
  await assert.rejects(s('status'))
  assert.ok(await s('calls')<=12)
 }
 for(const n of Object.values(nodes))assert.equal(n.one('select mask from grants').mask,0)
})
test('zero, duplicated, missing, substituted, late or unrelated observations never authorize a resend',t=>{
 const {p,b}=fixture(t),me=readJson(join(b,'local.json')).me
 const sign=(n,plan=p)=>signObservation(plan,me.signing,now(),n)
 for(const n of [0,2]){
  const a=assess(p,sign(n))
  assert.ok(a.verified)
  assert.equal(a.autoResend,false)
  assert.equal(a.action,n?'review-duplicates':'check-status')
 }
 const one=sign(1)
 for(const sample of [null,{...one,sig:'x'},sign(1,{...p,id:id()}),sign(1,{...p,source:identity('summit').address}),
    sign(1,{...p,sha256:hash('unrelated')}),sign(1,{...p,end:p.end-1}),sign(1,{...p,bytes:p.bytes+1}),
    {...one,p:{...one.p,count:2}},sign(1,{...p,start:p.start+1})]){
  const check=assess(p,sample)
  assert.equal(check.outcome,'unknown')
  assert.equal(check.autoResend,false)
  assert.ok(!check.verified)
 }
 assert.equal(assess({...p,destination:identity('link').address},one).outcome,'unknown')
 assert.throws(()=>signObservation(p,me.signing,p.end,1))
 assert.throws(()=>signObservation(p,me.signing,p.start-1,1))
 assert.throws(()=>signObservation(p,identity('link').signing,now(),1))
})
test('identical bytes deduplicate on disk, conflicting or invalid report is refused',t=>{
 const {b,bytes,p}=fixture(t),me=readJson(join(b,'local.json')).me,path=join(b,'review.sqlite')
 for(let i=0;i<2;i++)assert.equal(observe(path,p,bytes,me).p.count,1)
 const alt=Buffer.from(bytes.toString().normalize('NFC'))
 assert.throws(()=>reportBytes(p,alt))
 assert.throws(()=>observe(path,{...p,bytes:alt.length,sha256:hash(alt)},alt,me))
 assert.throws(()=>observe(path,p,bytes,me,()=>p.end))
 const bad=Buffer.from([0xff])
 assert.throws(()=>reportBytes({...p,bytes:1,sha256:hash(bad)},bad))
 assert.throws(()=>reportBytes({...p,bytes:1025},Buffer.alloc(1025)))
})
test('offline review, pre-approval blocks, changing peer after approval and exact cap',async t=>{
 const f=fixture(t),{p,A,B,log,code,bytes}=f
 await A('review',p)
 await assert.rejects(A('approve',code+'0'))
 await assert.rejects(A('send',bytes))
 await assert.rejects(A('review',{...p,id:id()}))
 assert.equal(log.length,0)
 await ready(f)
 await assert.rejects(A('send',Buffer.from('different')))
 for(let i=0;i<8;i++)assert.equal((await B('receive')).outcome,'unknown')
 await assert.rejects(B('receive'),e=>e.status===429)
 assert.equal((await B('stop')).grant,'closed')
 assert.equal(await B('calls'),12)
 await assert.rejects(A('send',bytes))
 await assert.rejects(B('receive'))
})
test('if the returning POST is ambiguous, its observer queries signed status without resending',async t=>{
 const f=fixture(t),{A,B,bytes,log}=f
 await ready(f)
 await A('send',bytes)
 f.controls.drop='link'
 await assert.rejects(B('receive'),/lost/)
 assert.equal((await B('status')).transport,'delivered')
 await assert.rejects(B('receive'))
 await A('receive')
 assert.equal((await B('status')).transport,'read')
 assert.equal(log.filter(([,k])=>k==='send').length,2)
})
