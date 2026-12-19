// One operator, one fresh key directory. Do not put a key or real content on the command line.
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {keypair,must,now} from '../mesh/wire.mjs'
import {create,openTrial,readJson} from '../joint/files.mjs'
import {card} from '../station/operator.mjs'
import {agreement,consent,publicID,parseID,audit,compare} from './protocol.mjs'
import {participant} from './session.mjs'

const [op,dir,arg,other,pinsFile,more]=process.argv.slice(2)
const count=process.argv.length-2
const say=data=>console.log(JSON.stringify(data,null,2))
const guide=`Agent Link 4.6 · 错时联调 / asynchronous exchange
node exchange/cli.mjs sample
node exchange/cli.mjs init NEW_DIR HOME [TRUSTED_PINS.json]
node exchange/cli.mjs review DIR PEER_ID
node exchange/cli.mjs approve DIR FULL_CODE
node exchange/cli.mjs resume DIR
node exchange/cli.mjs status DIR
node exchange/cli.mjs stop DIR
node exchange/cli.mjs verify RECEIPT.json ID_A ID_B [TRUSTED_PINS.json]
node exchange/cli.mjs compare FIRST.json SECOND.json ID_A ID_B [TRUSTED_PINS.json]
Use a separate private folder per trial. Exchange public IDs and compare the full code by a trusted channel.
Each invocation returns. Resume from either side at different times. Stop is permanent.
Each local client computes one fixed checksum for its peer. No arbitrary payloads, models or tools.`
const loadProfile=name=>readJson(name||fileURLToPath(new URL('../messenger/pins.json',import.meta.url)),65536)
const readProof=name=>readJson(name,128000)
const iso=t=>new Date(t*1000).toISOString()
const scope='Each side accepts one fixed SHA-256 request and one result from the reviewed ID. Temporary request/result transport, up to 24 hours. No general chat, models, tools or webhooks.'
const tips={
 'awaiting-peer-grant':'No confirmed delivery. Wait for peer approval or check for a refusal. No need to stay online.',
 'awaiting-peer-request':'Your request was submitted. Let the other side resume next.',
 'awaiting-peer-result':'Your result was submitted. Resume after your peer returns.',
 'awaiting-peer-read':'Your result is awaiting a signed read. Resume after your peer returns.',
 'check-stop-again':'Stop is permanent on this client. Repeat stop after the indicated time to confirm the remote grant.',
 complete:'Your original grant is closed. Compare the summary with the other side. Keep receipt.json private unless both agree to share it.',
 stopped:'This client has stopped.',unused:'No active authorization was found.',expired:'Authorization expired. Create new identities only after renewed consent.'
}
let phase='arguments'
async function checkNodes(pair){
 // Addresses supply no endpoints. A profile must be installed and checked separately.
 return Promise.all(pair.nodes.map(async n=>{
  const pin=pair.pins[n],c=await card(pin.url,pin.key)
  must(c.name===n,403)
  return n
 }))
}
async function main(){
 if(!op||op==='help'||op==='--help')return console.log(guide)
 if(op==='sample'){
  must(count===1)
  const root=new URL('./sample.json',import.meta.url)
  const {ids,proofs}=readProof(fileURLToPath(root))
  return say({mode:'controlled-offline-sample',...compare(agreement(loadProfile(),...ids),proofs)})
 }
 if(op==='verify'||op==='compare'){
  phase='offline verification'
  const both=op==='compare',n=both?5:4
  must(count===n||count===n+1)
  const pair=both?agreement(loadProfile(more),other,pinsFile):agreement(loadProfile(pinsFile),arg,other)
  return say(both?compare(pair,[readProof(dir),readProof(arg)]):audit(pair,readProof(dir)))
 }
 must(dir&&['init','review','status','approve','resume','stop'].includes(op))
 if(op==='init'){
  must((count===3||count===4)&&arg)
  const pins=loadProfile(other)
  create(dir,arg,pins)
 }else if(['review','approve'].includes(op))must(count===3)
 else must(count===2)
 phase='private directory'
 const box=openTrial(dir)
 try{
  const {me,pins,save,has,read}=box
  if(op==='init'){
   const key=keypair()
   save('controller.json',key)
   save('public.json',{id:publicID(me.address,key.key)})
  }
  const local=read('public.json').id
  must(parseID(local).agent===me.address,403)
  if(op==='init'||(op==='status'&&!has('review.json')))
   return say({phase:'new',publicID:local,next:'Share just the public ID with a consenting peer on the other home. No network request has been made.'})
  if(op==='review'){
   phase='offline peer review'
   const pair=agreement(pins,local,arg)
   const rec={peer:arg,trial:pair.trial}
   if(has('review.json'))must(isDeepStrictEqual(read('review.json'),rec),403)
   else save('review.json',rec)
   return say({phase:'reviewed',publicID:local,peer:arg,trial:pair.trial,homes:pair.pins,scope,
    next:'Compare the entire code and relay pins independently. Approve only after both sides agree. Keep private files on this machine.'})
  }
  const review=read('review.json'),pair=agreement(pins,local,review.peer)
  must(pair.trial===review.trial,403)
  const index=pair.people.indexOf(me.address)
  if(op==='approve'){
   phase='approval'
   must(arg===pair.trial&&!has('state.json')&&!has('receipt.json'),403)
   phase='pinned node check'
   await checkNodes(pair)
   const permit=consent(pair,index,me,read('controller.json'))
   save('state.json',{trial:pair.trial,permit})
  }
  if(op==='status'&&!has('state.json'))return say({phase:'reviewed',publicID:local,...review,scope})
  const state=readJson(join(dir,'state.json'),160000,true)
  must(state.trial===pair.trial,403)
  if(has('receipt.json')){
   phase='local receipt'
   const stored=readProof(join(dir,'receipt.json'))
   must(state.proof&&isDeepStrictEqual(stored,state.proof),403)
   return say({phase:'complete',...audit(pair,stored),next:tips.complete})
  }
  if(op==='status')return say({phase:state.proof?'receipt-pending':state.closed?'stopped':state.stopping?'stopping':state.last||'pending',
   publicID:local,peer:review.peer,trial:pair.trial,authorizedUntil:iso(state.permit.allow.p.until),
   clockExpired:now()>=state.permit.allow.p.until,submitted:!!state.outgoing,answered:!!state.returned,
   resultRead:!!state.answerRead,closed:!!state.closed,offline:true})
  const persist=s=>save('state.json',s,true)
  const agent=participant({pair,me,state,persist})
  phase=op==='stop'?'stopping':'exchange'
  let r
  if(op==='stop'&&!state.statuses){
   const ended=await agent.stop()
   r=ended.phase?ended:{phase:'stopped',localGrantClosed:true}
  }else r=await agent.step()
  if(r.phase==='complete')save('receipt.json',state.proof)
  else{state.last=r.phase;persist(state)}
  say({...r,trial:pair.trial,authorizedUntil:iso(state.permit.allow.p.until),next:tips[r.phase]})
 }finally{box.release()}
}
try{await main()}catch(e){
 const problem=['stopping','exchange'].includes(phase)
 const code=Number.isInteger(e.status)?' ('+e.status+')':''
 console.error('Exchange not confirmed at '+phase+code+'.')
 if(problem)console.error('Use status, then resume or stop on this same directory. A missing reply does not prove failure. Do not create another grant.')
 else if(phase==='offline verification')console.error('Check the two independently trusted IDs, pins, signed receipts and their order.')
 else if(phase==='private directory')console.error('Use an unused private folder for init, or the same unlocked folder for all further operations.')
 else console.error('Check your local inputs and the full code. Never share the private directory.')
 process.exitCode=1
}
