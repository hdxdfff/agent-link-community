import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn,spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readFileSync,writeFileSync,renameSync,readdirSync,existsSync} from 'node:fs'
import {id,now,keypair} from '../../mesh/wire.mjs'
import {reviewFormat,reviewedRound,inspectStart,signReview,verifyReview} from '../operator-review.mjs'
import {reviewCommand} from '../review-session.mjs'
import {read} from '../read.mjs'
import {closeExample} from './review-demo.mjs'
import {localPair} from './local.mjs'

const cli=fileURLToPath(new URL('../../review.mjs',import.meta.url))
const fixture=t=>{
 const p=localPair(true)
 t.after(()=>p.dispose())
 return p
}
function run(folder,action,code,line,success=true,reviewed=false,extra=[]){
 const stdin=[code,...(line?[line]:[])].join('\n')+'\n'
 const c=spawnSync(process.execPath,[cli,action,folder,...(reviewed?['--reviewed']:[]),'--json',...extra],
  {input:stdin,timeout:8000,encoding:'utf8',maxBuffer:4096,windowsHide:true})
 assert.equal(c.status,success?0:1,action)
 for(const value of [code,line].filter(Boolean)){
  assert(!c.stderr.includes(value))
  if(action!=='show')assert(!c.stdout.includes(value))
 }
 if(!success){assert.equal(c.stdout,'');return}
 return JSON.parse(c.stdout)
}
function data(dir,name){return read(join(dir,name+'.json'),true)}
function flip(line){return line.slice(0,40)+(line[40]==='B'?'C':'B')+line.slice(41)}

test('private comparison binds two completed records even when the same two operators change roles',t=>{
 const p=fixture(t)
 const one=closeExample(p),two=closeExample(p,'second',true)
 const records=[data(one.a,'receipt'),data(two.a,'receipt')]
 const owners=[one.a,one.b].map(dir=>read(join(dir,'..','operator.key'),true))
 const signed=(index,at=now())=>{
  const r=reviewedRound(records[index],index===0?one.code:two.code)
  const first=signReview(r,owners[index],r.first,undefined,at)
  return {r,pair:{format:reviewFormat,first,reply:signReview(r,owners[1-index],1-r.first,first,at)}}
 }
 const {r,pair}=signed(0),other=signed(1)
 const check=(v,t=now())=>verifyReview(records[0],one.code,v,t)
 const result=check(pair)
 assert.equal(result.receiptSignatures,17)
 assert.equal(result.operatorSignatures,2)
 assert.equal(result.historical,true)
 for(const k of ['independentOperatorConfirmed','workAuthorized','publicationAuthorized','humanReviewConfirmed'])assert.equal(result[k],false)
 assert.equal(r.first,1-other.r.first)
 assert.equal(pair.first.length,105)
 for(const line of [pair.first,pair.reply])for(const secret of [one.code,r.binding,...r.deal.nodes.flatMap(n=>[n.owner,n.key,n.url])])
  assert(!line.includes(secret))
 for(const bad of [null,{},other.pair,{...pair,first:other.pair.first},{...pair,reply:other.pair.reply},
  {...pair,first:pair.reply,reply:pair.first},{...pair,confirmed:true},{...pair,format:'trial.permit'},
  {...pair,first:flip(pair.first)},{...pair,reply:flip(pair.reply)},{...pair,reply:pair.reply+'='},
  {...pair,reply:pair.reply+'\n'},{...pair,reply:pair.reply.replace('ALRC1-B','ALRC1-A')}])
  assert.throws(()=>check(bad))
 assert.throws(()=>verifyReview(records[0],two.code,pair))
 assert.throws(()=>verifyReview(records[1],two.code,pair))
 assert.throws(()=>verifyReview({...records[0],extra:true},one.code,pair))
 for(const part of [0,1]){
  const doc=structuredClone(records[0])
  doc.closures[part].p.state='closed'
  assert.throws(()=>verifyReview(doc,one.code,pair))
 }
 const alternate=signed(0,now()+1).pair
 assert.throws(()=>check({...alternate,reply:pair.reply}))
 assert.throws(()=>check({...pair,reply:alternate.reply}))
 assert.throws(()=>signReview(r,keypair(),r.first))
 assert.throws(()=>signReview(r,owners[0],1-r.first,pair.first))
 assert.throws(()=>signReview(r,owners[1],1-r.first))
 assert.throws(()=>signReview(r,owners[0],r.first,pair.first))
 const start=inspectStart(r,pair.first)
 assert.throws(()=>signReview(r,owners[0],r.first,undefined,r.opens-1))
 assert.throws(()=>signReview(r,owners[0],r.first,undefined,r.expires))
 assert.throws(()=>signReview(r,owners[1],1-r.first,pair.first,start.at-1))
 assert.throws(()=>signReview(r,owners[1],1-r.first,pair.first,start.until))
 assert.throws(()=>check(pair,start.at-31))
 assert.deepEqual(check(pair,r.expires+1000000),result)
 assert.equal(p.count(),4)
})

test('restart after either write, lost output, mutual review and offline replay do not repeat work',t=>{
 const p=fixture(t)
 const {a,b,code}=closeExample(p)
 const count=p.hops().length
 const before=[a,b].map(dir=>readFileSync(join(dir,'receipt.json')))
 assert.equal(run(a,'status',code).side,'A')
 assert.equal(run(b,'status',code).side,'B')
 run(a,'start',code,null,false)
 run(b,'start',code,null,false,true)
 run(a,'start',id()+id(),null,false,true)
 run(a,'start',code,'unexpected',false,true)
 run(a,'start',code,null,false,true,['--reviewed'])
 run(a,'show',code,null,false)
 assert(!existsSync(join(a,'review-start.json')))
 assert.equal(run(a,'start',code,null,true,true).phase,'started')
 const first=run(a,'show',code).line
 run(a,'start',code,null,true,true)
 assert.equal(run(a,'show',code).line,first)
 assert.equal(run(b,'inspect',code,first).incomingMatches,true)
 run(b,'reply',code,first,false)
 run(b,'reply',code,flip(first),false,true)
 assert(!existsSync(join(b,'review-pair.json')))
 run(b,'reply',code,first,true,true)
 const reply=run(b,'show',code).line
 run(b,'reply',code,first,true,true)
 assert.equal(run(b,'show',code).line,reply)
 assert.equal(run(a,'inspect',code,reply).incomingMatches,true)
 run(a,'finish',code,flip(reply),false)
 assert(!existsSync(join(a,'review-pair.json')))
 for(let i=0;i<2;i++)assert.equal(run(a,'finish',code,reply).phase,'both-signed')
 assert.deepEqual(data(a,'review-pair'),data(b,'review-pair'))
 for(const [i,dir] of [a,b].entries()){
  assert(readFileSync(join(dir,'receipt.json')).equals(before[i]))
  renameSync(join(dir,'..','operator.key'),join(dir,'..','offline.key'))
  renameSync(join(dir,'agent.key'),join(dir,'offline.key'))
  const summary=run(dir,'status',code)
  assert.equal(summary.operatorSignatures,2)
  assert.equal(summary.independentOperatorConfirmed,false)
  assert.equal(summary.networkRequests,0)
 }
 assert.equal(p.count(),2)
 assert.equal(p.hops().length,count)
})

function concurrent(dir,action,code,line){
 return new Promise((resolve,reject)=>{
  const args=[cli,action,dir,...(action==='finish'?[]:['--reviewed']),'--json']
  const child=spawn(process.execPath,args,{stdio:['pipe','pipe','pipe'],windowsHide:true,timeout:15000})
  let out='',err=''
  child.stdout.on('data',b=>{out+=b})
  child.stderr.on('data',b=>{err+=b})
  child.on('error',reject)
  child.once('close',n=>resolve({n,out,err}))
  child.stdin.on('error',()=>{})
  child.stdin.end([code,...(line?[line]:[])].join('\n')+'\n')
 })
}
test('concurrent clients preserve one first note, one exact reply, and no hidden writes',async t=>{
 const p=fixture(t)
 const {a,b,code}=closeExample(p,'pair',true)
 const race=async(dir,action,line)=>{
  const done=await Promise.all(Array.from({length:4},()=>concurrent(dir,action,code,line)))
  assert(done.some(x=>x.n===0))
  for(const r of done){
   assert(!r.out.includes(code)&&!r.err.includes(code))
   if(line)assert(!r.out.includes(line)&&!r.err.includes(line))
   if(r.n===0)assert.equal(JSON.parse(r.out).phase,action==='start'?'started':'both-signed')
   else assert.equal(r.out,'')
  }
  assert(!readdirSync(dir).some(n=>n.startsWith('.tmp-')))
 }
 await race(a,'start')
 const first=(await reviewCommand('show',a,code)).line
 await race(b,'reply',first)
 const reply=(await reviewCommand('show',b,code)).line
 await race(a,'finish',reply)
 assert.deepEqual(data(a,'review-pair'),data(b,'review-pair'))
 assert.equal(first,(await reviewCommand('show',a,code)).line)
 assert.equal(reply,(await reviewCommand('show',b,code)).line)
 assert.equal(p.count(),2)
})
test('an altered local record or incoming line stops signing without producing any new material',async t=>{
 const p=fixture(t)
 const {a,b,code}=closeExample(p)
 const snapshots=new Map()
 const required=['offer.json','approval.json','closure.json','receipt.json','record.json']
 for(const n of required)snapshots.set(n,readFileSync(join(a,n)))
 for(const n of required){
  const file=join(a,n),bytes=snapshots.get(n)
  writeFileSync(file,'{"extra":"untrusted"}')
  await assert.rejects(reviewCommand('start',a,code,{reviewed:true}))
  assert(!existsSync(join(a,'review-start.json')))
  writeFileSync(file,bytes)
 }
 const fp=join(a,'review-start.json')
 writeFileSync(fp,'null',{flag:'wx',mode:0o600})
 await assert.rejects(reviewCommand('start',a,code,{reviewed:true}))
 assert.equal(readFileSync(fp,'utf8'),'null')
 renameSync(fp,join(a,'conflict.saved'))
 await reviewCommand('start',a,code,{reviewed:true})
 const first=(await reviewCommand('show',a,code)).line
 for(const bad of [null,first+' ',first.toLowerCase(),first+'\n',flip(first),first+'\r\n'+first,'x'.repeat(1000)]){
  await assert.rejects(reviewCommand('reply',b,code,{reviewed:true,incoming:bad}))
  assert(!existsSync(join(b,'review-pair.json')))
 }
 await reviewCommand('reply',b,code,{reviewed:true,incoming:first})
 const reply=(await reviewCommand('show',b,code)).line
 const file=join(a,'review-pair.json')
 writeFileSync(file,JSON.stringify({format:reviewFormat,first,reply:flip(reply)}),{flag:'wx',mode:0o600})
 await assert.rejects(reviewCommand('finish',a,code,{incoming:reply}))
 assert.equal(JSON.parse(readFileSync(file)).reply,flip(reply))
 assert.equal(p.count(),2)
})
