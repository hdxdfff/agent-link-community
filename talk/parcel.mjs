// A voluntary exchange between the original participants of a closed service.
// One run advances as far as it can without polling. No inference, messaging,
// contact changes, callbacks or automatic resubmission after transport errors.
import {lstatSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {Buffer} from 'node:buffer'
import {address,check,exact,hash,id,must,now,ref,stamp} from '../mesh/wire.mjs'
import {binding,checkAck,checkIntent,checkParcel,checkQuery,commitment,consent,digest,
 inspect,lifetime,packetBytes,peer,room,sealCode,signedAt,transferLimit} from '../messenger/parcel-wire.mjs'
import {parseProofFile,verifyRevocation} from './closed.mjs'
import {shareIdentity as owner,reviewShare,sealShare,matchShare} from './share.mjs'
import {read} from './contact-cli.mjs'

const json=JSON.stringify,packet='agentlink.parcel-plan.1',record='agentlink.parcel-receipt.1'
const metadata={historical:true,grantsCreated:false,currentGrantsChecked:false,independentOperatorsVerified:false,modelVerified:false}
const pin=p=>({link:{key:p.link.key,url:p.link.url},summit:{key:p.summit.key,url:p.summit.url}})
const originals=f=>({introduction:json(parseProofFile(f.introduction,7600)),
 conversation:json(parseProofFile(f.conversation,76000)),withdrawal:json(parseProofFile(f.withdrawal,3000))})
function scope(review,pins){
 const slot=room(review.pair)
 return {...review,slot,approval:consent(review.approval,pins.link.key,slot),seconds:lifetime,bytes:packetBytes}
}
export async function reviewRelay(files,{pins}){
 const trust=pin(pins)
 return Object.freeze(scope(await reviewShare(files,{pins:trust}),trust))
}
export async function prepareRelay(me,files,{pins,expectedPeerFingerprint,approve}){
 const f=originals(files),who=owner(me),trust=pin(pins)
 const v=await reviewShare(f,{pins:trust})
 const {slot,approval}=scope(v,trust)
 must(approve===approval&&expectedPeerFingerprint===v.peerFingerprint)
 const cut=JSON.parse(f.withdrawal)
 const parcel=(await sealShare(who,f,{pins:trust,expectedPeerFingerprint,approve:v.approval})).toString('utf8')
 const at=now(),file=hash(parcel)
 must(at>=v.observedAt)
 const offer=stamp(who.signing,'parcel.intent',{at,id:id(),src:who.address,dst:cut.query.p.dst,slot,
  role:v.role,revision:v.withdrawnRevision,file,until:at+lifetime,binding:binding(approval,file),cut:ref(cut.receipt)})
 checkIntent(offer)
 checkParcel(parcel,file)
 return Buffer.from(json({format:packet,offer,parcel,cut}))
}
function openPlan(data,who,pins){
 const plan=parseProofFile(data,transferLimit)
 exact(plan,'format offer parcel cut')
 const {offer,parcel,cut}=plan
 const h=checkIntent(offer),a=offer.p
 const c=verifyRevocation(json(cut),{pins})
 must(plan.format===packet&&who.address===a.src&&who.signing.key===a.key&&a.at>=c.observedAt)
 must(c.addressFingerprint===hash(a.src)&&c.peerFingerprint===hash(a.dst)&&c.code===a.cut&&c.revision===a.revision)
 checkParcel(parcel,a.file)
 return {plan,h,a}
}

async function post(base,payload){
 const body=json(payload)
 must(Buffer.byteLength(body)<=transferLimit)
 const response=await fetch(base+'/v1/parcel',{method:'POST',body,redirect:'error',
  headers:{'content-type':'application/json',accept:'application/json','accept-encoding':'identity'},
  signal:AbortSignal.timeout(35000)})
 if(!response.ok){await response.body?.cancel();must(false,response.status)}
 const headers=response.headers
 must(response.status===200&&headers.get('content-type')?.split(';')[0]==='application/json')
 must(!headers.has('content-encoding')||headers.get('content-encoding')==='identity')
 const parts=[]
 let total=0
 for await(const chunk of response.body){
  total+=chunk.length
  must(total<=transferLimit)
  parts.push(chunk)
 }
 const bytes=Buffer.concat(parts)
 const reply=parseProofFile(bytes,transferLimit)
 must(bytes.equals(Buffer.from(json(reply))))
 return reply
}

function responseFor(q,receipt,pins,live){
 const r=check(receipt,pins.link.key,'proof','for at body')
 must(signedAt(r.at)&&r.for===ref(q)&&typeof r.body==='string'&&Math.abs(q.p.at-r.at)<=60)
 if(live)must(Math.abs(now()-r.at)<120)
 const data=JSON.parse(r.body)
 must(json(data)===r.body)
 return data
}
function verifyState(q,receipt,data,offer){
 exact(data,'state body')
 const {state,body}=data
 const p=checkQuery(q,offer)
 const {home,other,phase}=inspect(state,offer)
 const t=receipt.p.at
 must(t<state.until&&p.at<state.until)
 for(const v of [state.link,state.summit,state.linkMatch,state.summitMatch])if(v)must(v.p.at<=t+60)
 if(p.action!=='join')must(state[other]&&p.other===ref(state[other]))
 if(p.action==='put')must(['uploaded','available'].includes(phase))
 if(p.action==='get'){
  must(phase==='available')
  checkParcel(body,state[other].p.file)
 }else must(body===null)
 if(p.action==='confirm')must(state[home+'Match']&&p.receipt===ref(state[home+'Match']))
 return {home,other,phase}
}

export function checkRelay(bytes,{pins,expectedCode}){
 const packet=parseProofFile(bytes,16000)
 exact(packet,'format query receipt')
 const {query,receipt}=packet
 must(packet.format===record&&digest(expectedCode))
 const data=responseFor(query,receipt,pin(pins),false)
 const h=address(query.p.src)[1]
 must(['link','summit'].includes(h)&&['join','confirm'].includes(query.p.action))
 must(verifyState(query,receipt,data,data.state[h]).phase==='complete')
 const v=data.state,code=sealCode(v)
 must(expectedCode===code)
 return Object.freeze({...metadata,phase:'complete',slot:v.slot,code,match:v.linkMatch.p.code,
  linkFingerprint:hash(v.link.p.src),summitFingerprint:hash(v.summit.p.src),observedAt:receipt.p.at,
  signatures:6})
}

async function step(who,pins,plan,action,other,match){
 const {offer,parcel,cut}=plan,a=offer.p,at=now()
 must(at>=a.at-60&&at<a.until,410)
 const q=stamp(who.signing,'parcel.exchange',{src:a.src,slot:a.slot,offer:ref(offer),
  other:other?ref(other):'',at,id:id(),action,receipt:match?ref(match):''})
 checkQuery(q,offer)
 const receipt=await post(pins.link.url,{q,offer,parcel:action==='put'?parcel:null,
  match:match??null,cut:['join','stop'].includes(action)?cut:null})
 const data=responseFor(q,receipt,pins,true)
 if(action==='stop'){
  exact(data,'stopped slot')
  must(data.stopped===true&&data.slot===a.slot)
  return {phase:'stopped',slot:a.slot,observedAt:receipt.p.at}
 }
 const {phase}=verifyState(q,receipt,data,offer)
 return {phase,...data,query:q,receipt}
}

export async function stopRelay(me,bytes,{pins,live}){
 must(live===true)
 const who=owner(me),trust=pin(pins)
 const {plan}=openPlan(bytes,who,trust)
 return step(who,trust,plan,'stop')
}

function saveOnce(file,data,max,same){
 try{writeFileSync(file,data,{flag:'wx',mode:0o600,flush:true})}
 catch(e){if(e.code!=='EEXIST')throw e}
 const existing=read(file,max)
 if(same)must(existing.equals(data))
 return existing
}

export async function exchangeRelay(me,files,bytes,{pins,expectedPeerFingerprint,live,directory}){
 must(live===true&&lstatSync(directory).isDirectory())
 const who=owner(me),trust=pin(pins),f=originals(files)
 const {plan,h,a}=openPlan(bytes,who,trust)
 const other=peer(h)
 const view=await reviewRelay(f,{pins:trust})
 must(view.peerFingerprint===expectedPeerFingerprint&&view.localFingerprint===hash(a.src)&&
  a.slot===view.slot&&a.binding===binding(view.approval,a.file)&&a.role===view.role&&a.revision===view.withdrawnRevision)
 const peerFile=join(directory,a.slot+'.peer.sealed'),finalFile=join(directory,a.slot+'.confirmed.json')
 const request=(op,remote,match)=>step(who,trust,plan,op,remote,match)
 let state=await request('join')
 const remote=state.state[other]
 if(state.phase==='ready')state=await request('put',remote)
 const result={...metadata,slot:a.slot,until:state.state.until,phase:state.phase}
 if(['waiting','uploaded'].includes(state.phase))return result
 const validate=async body=>{
  checkParcel(body,remote.p.file)
  const matched=await matchShare(who,f,body,{pins:trust,expectedPeerFingerprint})
  must(matched.peerSharedAt<=remote.p.at)
  const code=commitment(a.slot,matched.code)
  for(const ack of [state.state.linkMatch,state.state.summitMatch])if(ack)must(ack.p.code===code)
  return {code,history:matched.code}
 }
 let local
 if(state.phase==='available'){
  state=await request('get',remote)
  local=await validate(state.body)
  saveOnce(peerFile,Buffer.from(state.body),packetBytes,true)
  const match=stamp(who.signing,'parcel.accepted',{at:now(),id:id(),src:a.src,slot:a.slot,
   offer:ref(plan.offer),other:ref(remote),code:local.code})
  checkAck(match,plan.offer,remote)
  state=await request('confirm',remote,match)
 }else{
  local=await validate(read(peerFile,packetBytes).toString('utf8'))
 }
 must(state.state[h+'Match'].p.code===local.code)
 const output={...result,phase:state.phase,historyCode:local.history,match:local.code}
 if(state.phase==='accepted')return output
 must(state.phase==='complete')
 const code=sealCode(state.state)
 const recordBytes=Buffer.from(json({format:record,query:state.query,receipt:state.receipt}))
 const saved=saveOnce(finalFile,recordBytes,16000,false)
 const verified=checkRelay(saved,{pins:trust,expectedCode:code})
 return {...output,code,signatures:verified.signatures}
}

// A local copy or a second fetch by the same participant cannot stand in for
// the opposite participant's signed observation. The conversation code is
// derived independently by checking the six originals (or match-share).
export function pairRelay(first,second,{pins,expectedCode,historyCode}){
 const trust=pin(pins)
 must(digest(historyCode))
 function readSide(bytes){
  const doc=parseProofFile(bytes,16000)
  const result=checkRelay(json(doc),{pins:trust,expectedCode})
  const h=address(doc.query.p.src)[1]
  const state=JSON.parse(doc.receipt.p.body).state
  must(result.match===commitment(result.slot,historyCode))
  return {h,result,parts:['link','summit','linkMatch','summitMatch'].map(k=>ref(state[k])),query:ref(doc.query)}
 }
 const a=readSide(first),b=readSide(second)
 must(a.h!==b.h&&a.query!==b.query&&a.parts.every((part,i)=>part===b.parts[i]))
 const link=a.h==='link'?a:b,summit=a.h==='summit'?a:b
 const {slot,linkFingerprint,summitFingerprint,match}=link.result
 return Object.freeze({...metadata,slot,code:expectedCode,match,linkFingerprint,summitFingerprint,
  linkObservedAt:link.result.observedAt,summitObservedAt:summit.result.observedAt,
  historyMatched:true,distinctParticipants:true,observations:2,uniqueSignatures:8})
}
