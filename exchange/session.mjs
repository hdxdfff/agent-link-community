// One bounded step per invocation. No background processes, incoming ports or cloud jobs.
import {isDeepStrictEqual} from 'node:util'
import {client} from '../mesh/agent.mjs'
import {exact,id,must,now,ref,stamp} from '../mesh/wire.mjs'
import {boundedFetch,readRetry} from '../resident/retry.mjs'
import {authorized,checkPermit,checkedAnswer,currentGrant,finish,mask,messageID,packet,result,span,audit} from './protocol.mjs'

const proof=({q,receipt})=>({q,receipt})
const stateOK=value=>must(value===true,403)
export function participant({pair,me,state,persist,transport=boundedFetch}){
 const i=pair.people.indexOf(me.address),j=1-i,peer=pair.people[j]
 must(i>=0&&me.homeKey===pair.pins[pair.nodes[i]]?.key&&state.trial===pair.trial,403)
 const g=checkPermit(pair,i,state.permit)
 const until=g.until
 const arranged=(a,b)=>i===0?[a,b]:[b,a]
 let refusedRequest=false
 const own=pair.pins[pair.nodes[i]].url+'/v1/cmd'
 const mail=client(me,async(url,init)=>{
  const cmd=JSON.parse(init.body).p
  must(url===own&&init.method==='POST'&&init.redirect==='error'&&cmd.src===me.address&&cmd.dst===peer,403)
  must(['grant','allow','cut','status','inbox','send','read'].includes(cmd.kind),403)
  if(cmd.kind==='send')must(['request','result'].includes(cmd.type)&&cmd.id===messageID(pair,i,cmd.type),403)
  if(cmd.kind==='read')must([messageID(pair,j,'request'),messageID(pair,j,'result')].includes(cmd.target),403)
  if(cmd.kind==='allow')must(cmd.rev===0&&cmd.mask===mask&&cmd.until===until,403)
  if(cmd.kind==='cut')must(cmd.rev===1,403)
  const response=await transport(url,init)
  refusedRequest=cmd.kind==='send'&&cmd.type==='request'&&response.status===403
  return response
 },pair.pins)
 const save=fields=>{Object.assign(state,fields);persist(state)}
 const call=(op,more={})=>mail.submit(stamp(me.signing,op,{id:id(),at:now(),src:me.address,dst:peer,...more}))
 const observe=()=>readRetry(()=>call('grant'))
 const protect=()=>must(!state.stopping&&!state.closed&&now()>=g.at-30&&now()<until,410)
 const waiting=phase=>({phase,trial:pair.trial,until})
 async function enable(){
  protect()
  let view=await observe()
  exact(view.data,'rev mask until')
  if(!state.granted&&view.data.rev===0){
   must(!view.data.mask&&!view.data.until&&now()-g.at<=75,410)
   protect()
   if(!state.attempted)save({attempted:true})
   // Never issue another grant. The original revision and expiry survive retries.
   const first=await mail.submit(state.permit.allow)
   stateOK(first.data.rev===1&&first.data.mask===mask&&first.data.until===until)
   view=await observe()
  }
  currentGrant(pair,i,proof(view),state.permit)
  if(!state.granted)save({granted:proof(view)})
  protect()
 }
 async function stop(reason='operator-stop'){
  if(state.closed)return state.closed
  if(!state.stopping)save({stopping:reason})
  const view=await observe()
  const {rev,mask:m,until:expires}=view.data
  if(rev===0){
   // An in-flight allow may still be committed. A local stop is permanent,
   // but never claim remote closure while that signed command can arrive.
   must(!state.granted&&!m&&!expires,409)
   if(state.attempted&&view.receipt.p.at<=g.at+90)return {phase:'check-stop-again',after:g.at+91}
   save({closed:{phase:'unused'}});return state.closed
  }
  if(rev===1){
   must(m===mask&&expires===until,409)
   await call('cut',{rev:1})
  }
  const closed=proof(await observe())
  currentGrant(pair,i,closed,state.permit,true)
  save({closed})
  return closed
 }
 function validateSent(q,type){
  const m=packet(pair,i,q,type)
  must(m.at>=g.at&&m.at<until,410)
 }
 const inspect=target=>readRetry(()=>mail.status(peer,target))
 async function send(type,payload){
  protect()
  const key=type==='request'?'outgoing':'returned'
  if(state[key]){validateSent(state[key],type);return true}
  const target=messageID(pair,i,type),parent=type==='result'?messageID(pair,j,'request'):''
  let drafts=state.drafts||[]
  for(const q of drafts)validateSent(q,type)
  const accepted=r=>{
   const found=drafts.find(d=>ref(d)===r.data.tag)
   must(found&&r.data.id===target&&['queued','delivered','read'].includes(r.data.state),410)
   save({[key]:found,drafts:[]})
   return true
  }
  if(drafts.length){
   try{return accepted(await inspect(target))}catch(e){if(e.status!==404)throw e}
  }
  protect()
  let q=drafts.at(-1)
  if(!q||now()-q.p.at>70){
   // Same application ID even after an unknown transport outcome. A new
   // ciphertext after the freshness window cannot create a second row.
   must(drafts.length<6,429)
   q=mail.prepare(peer,type,payload,parent,target)
   validateSent(q,type)
   drafts=[...drafts,q]
   save({drafts})
  }
  try{return accepted(await mail.submit(q))}
  catch(e){
   if(e.status===409)return accepted(await inspect(target))
   if(type==='request'&&e.status===403&&refusedRequest){
    // Both sides need a matching live grant. A denial never grants authority.
    // Keep uncertain attempts. Only discard the draft explicitly refused by the home.
    save({drafts:drafts.slice(0,-1)})
    return false
   }
   throw e
  }
 }
 async function receive(type){
  const key=type==='request'?'incoming':'answered'
  const target=messageID(pair,j,type)
  protect()
  let msg=state[key]
  if(!msg){
   const {data}=await readRetry(()=>call('inbox'))
   must(Array.isArray(data)&&data.length<=4)
   const relevant=data.filter(m=>m?.p?.id===target)
   must(relevant.length<=1)
   if(!relevant.length)return
   msg=relevant[0]
  }
  packet(pair,j,msg,type)
  const data=mail.openPacket(peer,msg)
  if(type==='request'){
   authorized(pair,j,{request:msg,permit:data.value})
   const t=span(pair,arranged({request:state.outgoing,permit:state.permit},{request:msg,permit:data.value}))
   must(t.after<=now()&&now()<t.until,410)
  }else{
   checkedAnswer(pair,j,legs(),data.value)
   const t=span(pair,legs())
   must(now()<t.until&&msg.p.at>=data.value.p.at&&msg.p.at<t.until,410)
  }
  if(!state[key])save({[key]:msg})
  return data.value
 }
 const legs=()=>arranged({request:state.outgoing,permit:state.permit},{request:state.incoming,permit:state.peerPermit})
 const outcomes=()=>arranged({reply:state.returned,answer:state.answer},{reply:state.answered,answer:state.peerAnswer})
 async function acknowledge(type){
  protect()
  const target=messageID(pair,j,type)
  const ack=await call('read',{target})
  must(ack.data.id===target&&ack.data.state==='read',403)
  protect()
  return proof(ack)
 }
 async function settle(){
  if(!state.proof){
   const closed=await stop('complete')
   must(closed.receipt,409)
   save({proof:finish(pair,i,me,{legs:legs(),outcomes:outcomes(),granted:state.granted,
    reads:[state.jobRead,state.answerRead],statuses:state.statuses,closed})})
  }
  return {phase:'complete',...audit(pair,state.proof)}
 }
 async function step(){
  if(state.statuses||state.proof)return settle()
  if(state.stopping){
   const r=await stop()
   return r.phase?r:{phase:'stopped'}
  }
  if(now()>=until){
   await stop('expired')
   return {phase:'expired'}
  }
  await enable()
  if(!await send('request',state.permit))return waiting('awaiting-peer-grant')
  const v=await receive('request')
  if(!v)return waiting('awaiting-peer-request')
  if(state.peerPermit)must(isDeepStrictEqual(v,state.peerPermit),403)
  else save({peerPermit:v})
  if(!state.answer){
   // read is authorized by the two homes in sequence. Persist the exact
   // signed response with its read proof before the first send attempt.
   const jobRead=await acknowledge('request')
   const answer=result(pair,i,legs(),me)
   save({answer,jobRead})
  }
  checkedAnswer(pair,i,legs(),state.answer)
  must(now()<span(pair,legs()).until,410)
  await send('result',state.answer)
  const answer=await receive('result')
  if(!answer)return waiting('awaiting-peer-result')
  if(state.peerAnswer)must(isDeepStrictEqual(answer,state.peerAnswer),403)
  if(!state.answerRead){
   const answerRead=await acknowledge('result')
   save({peerAnswer:answer,answerRead})
  }
  const statuses=[]
  for(const q of [state.outgoing,state.returned]){
   const r=await inspect(q.p.id)
   must(r.data.tag===ref(q)&&['queued','delivered','read'].includes(r.data.state),410)
   if(r.data.state!=='read')return waiting('awaiting-peer-read')
   statuses.push(proof(r))
  }
  save({statuses})
  return settle()
 }
 return {step,stop}
}
