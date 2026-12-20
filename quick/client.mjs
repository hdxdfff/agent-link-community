// Pinned official correspondent, two synthetic checks, no caller-supplied content.
import {must,proof,exact,now,ref} from '../mesh/wire.mjs'
import {consent,audit,publicID} from '../exchange/protocol.mjs'
import {participant} from '../exchange/session.mjs'
import {purpose,limits,signedRequest,verifyRequest,offerDetails,verifyPublic} from './protocol.mjs'
import {boundedFetch} from '../resident/retry.mjs'

export function visitor({profile,me,owner,state,persist,transport=boundedFetch}){
 const save=fields=>{Object.assign(state,fields);persist(structuredClone(state))}
 const request=(kind,ticket)=>signedRequest(profile,me,owner,kind,ticket)
 const post=async req=>{
  const response=await transport(profile.summit.url+'/v1/public-check',{method:'POST',body:JSON.stringify(req),
   headers:{'content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(22000)})
  must(response.ok,response.status)
  const text=await response.text()
  must(text.length<46000,413)
  const receipt=JSON.parse(text)
  const data=proof(receipt,profile.summit.key,'proof',req.q)
  return {receipt,data}
 }
 const service=async(action,ticket)=>{
  const {data}=await post(request(action,ticket))
  exact(data,'ticket phase proof')
  must(data.ticket===ticket&&['active','offered','awaiting-peer-request','awaiting-peer-result','awaiting-peer-read',
   'awaiting-peer-grant','stopped','expired','check-stop-again','complete'].includes(data.phase),403)
  if(data.phase==='complete')must(data.proof?.side===1,403)
  else must(data.proof===null)
  return data
 }
 const local=pair=>participant({pair,me,state:state.local,transport,persist:local=>save({local})})
 function offer(){
  const o=offerDetails(profile,state.enrollment)
  must(o.pair.people[0]===me.address&&o.pair.roles[0].controller===owner.key,403)
  return o
 }
 async function init(){
  must(!state.stopped,410)
  if(!state.join)save({join:request('join')})
  if(!state.enrollment){
   const p=verifyRequest(profile,state.join)
   must(p.key===owner.key&&p.action==='join'&&p.guest===publicID(me.address,owner.key),403)
   let enrollment
   if(now()-p.at>45){
    // Recover only the same unactivated offer. A delayed response must not
    // generate another pair, trigger a call or extend the original deadline.
    must(now()<p.at+limits.seconds,410)
    const {data}=await post(request('recover',ref(state.join.q)))
    exact(data,'enrollment')
    enrollment=data.enrollment
    must(ref(enrollment.request.q)===ref(state.join.q),403)
   }else{
    verifyRequest(profile,state.join,true)
    const {receipt}=await post(state.join)
    enrollment={request:state.join,receipt}
   }
   offerDetails(profile,enrollment)
   save({enrollment})
  }
  const {pair}=offer()
  if(!state.local){
   offerDetails(profile,state.enrollment,true)
   save({local:{trial:pair.trial,permit:consent(pair,0,me,owner)}})
  }
  return pair.trial
 }
 async function stop(){
  if(state.done)return state.done
  if(!state.stopped)save({stopped:true})
  if(!state.enrollment)return {phase:'stopped-before-approval'}
  const {pair,ticket}=offer()
  const mine=state.local?await local(pair).stop():{phase:'unused'}
  const other=await service('stop',ticket)
  const localCheck=mine.phase==='check-stop-again',remoteCheck=other.phase==='check-stop-again'
  const result={phase:localCheck||remoteCheck?'check-stop-again':'stopped',localClosed:!localCheck,peer:other.phase}
  save({stopReport:result})
  return result
 }
 async function step(){
  if(state.done){
   const result=verifyPublic(state.bundle,profile)
   return {phase:'complete',...result}
  }
  if(state.stopped)return stop()
  const trial=await init(),{pair,ticket}=offer()
  const self=local(pair)
  // Create the scoped local grant and its deterministic request first.
  const mine=await self.step()
  if(['expired','stopped','check-stop-again'].includes(mine.phase))return stop()
  if(!state.other){
   const remote=await service('step',ticket)
   if(['expired','stopped','check-stop-again'].includes(remote.phase))return stop()
   if(remote.proof){
    audit(pair,remote.proof)
    save({other:remote.proof})
   }
  }
  if(state.local.proof&&state.other){
   const bundle={version:purpose,enrollment:state.enrollment,proofs:[state.local.proof,state.other]}
   const result={phase:'complete',...verifyPublic(bundle,profile)}
   save({bundle,done:result})
   return result
  }
  return {phase:'in-progress',trial,local:mine.phase,serviceClosed:Boolean(state.other)}
 }
 return {init,step,stop}
}
