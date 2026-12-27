import {Buffer} from 'node:buffer'
import {exact,now,must} from '../mesh/wire.mjs'
import {appointment} from './protocol.mjs'
import {withTrial} from './files.mjs'
import {ownLink,parseLink,pairLinks,endpoint,authorize,validate,checkResponse,confirmRelay,requester,unsealOffer,copies} from './meet.mjs'

const date=t=>new Date(t*1000).toISOString()
const base=Object.freeze({workAuthorized:false,independentOperatorConfirmed:false,modelCalls:0})
async function send(transport,url,q){
 const s=q?JSON.stringify(q):null
 must(!s||Buffer.byteLength(s)<=4000,413)
 const r=await transport(url+(q?endpoint:'/v1/pilot/card'),{
  method:q?'POST':'GET',redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(12000),
  ...(q?{headers:{'content-type':'application/json'},body:s}:{})
 })
 if(r.status!==200||r.redirected||r.headers.get('content-type')?.split(';')[0].trim()!=='application/json'||!r.body){
  await r.body?.cancel()
  must(false,r.status>=400?r.status:403)
 }
 const chunks=[]
 let count=0
 for await(const chunk of r.body){
  count+=chunk.byteLength
  must(count<=(q?6400:900),413)
  chunks.push(chunk)
 }
 const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(chunks))
 const value=JSON.parse(text)
 must(JSON.stringify(value)===text,403)
 return value
}
async function control(d,op,to,transport){
 const {line,n,until}=ownLink(d.mine)
 const q=authorize(d.mine,d.owner,d.agent,to,op)
 const reply=await send(transport,n.url,q)
 validate(q)
 const v=checkResponse(n.key,q,reply)
 exact(v,'phase until remaining')
 must(v.until===until&&Number.isSafeInteger(v.remaining),403)
 if(v.phase==='shared')must(v.remaining>0&&v.remaining<=copies&&v.until>now(),410)
 else must(['issued','stopped','expired','matched'].includes(v.phase)&&v.remaining===0,403)
 if(op==='share')must(v.phase==='shared',410)
 if(op==='stop')must(v.phase==='stopped',409)
 return {...base,phase:v.phase,expires:date(v.until),remaining:v.remaining,confirmedAtRelay:true,
  stopRecorded:d.has('meeting-stop.json'),priorApprovalSaved:d.has('approval.json'),
  target:parseLink(to).url,commonNamespace:pairLinks(line,to).common}
}
function checked(d,other,to,source){
 const {deal,i,vote}=d.prepare(other)
 must(!vote&&deal.protocol===appointment&&ownLink(other).line===to,403)
 return {...base,phase:'review',source,local:i,role:i===deal.host?'reserve':'visit',code:deal.code,
  commonNamespace:deal.commonNamespace,parties:deal.nodes,waitHours:deal.nodes[deal.host].wait/3600,
  latest:date(deal.latest),scope:'One fixed SHA-256 request each way after separate approval. Compare both identities and the full code independently.'}
}
// Called only after the normal trial close has been durably recorded.
// A missing open response can mean either that admission matched the offers
// or that only a still-retrievable share exists. Resolve both cases.
export async function stopAfterClose(d,transport=fetch){
 const {from,to}=d.get('meeting.json')
 must(from===ownLink(d.mine).line&&d.has('closure.json'),403)
 if(!d.has('meeting-stop.json'))d.put('meeting-stop.json',{from,to})
 let state
 try{state=await control(d,'state',to,transport)}
 catch(e){if(e.status!==404)throw e}
 if(!state||state.phase==='shared'||state.phase==='issued')state=await control(d,'stop',to,transport)
 must(['stopped','matched','expired'].includes(state.phase)&&state.remaining===0,409)
 return state.phase
}
export async function meet(folder,op,other,transport=fetch){
 must(['address','share','receive','state','stop'].includes(op)&&(op==='share'?typeof other==='string':other===undefined))
 return withTrial(folder,async d=>{
  const {line,n,until}=ownLink(d.mine)
  must(!d.has('approval.json')||op==='state',409)
  if(!['state','stop'].includes(op)){
   must(!d.has('meeting-stop.json')&&!d.has('closing.json')&&!d.has('closure.json'),410)
   must(n.at<=now()+45,408)
  }
  if(op==='address'){
   must(until>now()+30,410)
   return {...base,phase:'address',address:line,expires:date(until),role:n.wait?'reserve':'visit',connections:0}
  }
  if(op==='share'&&!d.has('meeting.json')){
   must(!d.has('peer.json'),409)
   pairLinks(line,other)
   must(until>now()+30,410)
   d.put('meeting.json',{from:line,to:other})
  }
  must(d.has('meeting.json'),404)
  const saved=d.get('meeting.json')
  exact(saved,'from to')
  const {from,to}=saved
  must(from===line&&(op!=='share'||other===to),409)
  const {b}=pairLinks(line,to)
  if(op==='stop'&&!d.has('meeting-stop.json'))d.put('meeting-stop.json',{from,to})
  if(op!=='receive')return control(d,op,to,transport)
  if(d.has('peer.json'))return checked(d,d.get('peer.json'),to,'local')
  must(until>now(),410)
  const local=await control(d,'state',to,transport)
  must(local.phase==='shared'||local.phase==='issued',410)
  // Only the explicit receive command can issue a GET to the selected
  // origin. Confirm its signed public card before disclosing our proof.
  const peer=confirmRelay(to,await send(transport,b.url))
  const request=requester(d.mine,d.owner,d.agent,to)
  try{
   const theirs=unsealOffer(request,await send(transport,b.url,request.q),peer)
   must(until>now(),410)
   const report=checked(d,theirs,to,'encrypted')
   d.put('peer.json',theirs)
   return report
  }finally{request.reply.secretKey.fill(0)}
 })
}
