// One execution path for the legacy CLI and the guided meeting commands.
// All approval comparisons and state changes take place under the round lock.
import {setTimeout as sleep} from 'node:timers/promises'
import {isDeepStrictEqual} from 'node:util'
import {read,withTrial} from './files.mjs'
import {exact,must,now} from '../mesh/wire.mjs'
import {appointment,permit,verifyClosed,scheduled,localVisit,localScope,reserve,visit,checkSlot} from './protocol.mjs'
import {signedControl,sendControl} from './client.mjs'
import {receiveSlot} from './pickup.mjs'
import {stopAfterClose} from './meet-client.mjs'

export async function trialAction(argv,say,{paired=false,expected,notice=s=>console.error(s),exit=n=>{process.exitCode=n}}={}){
 const [op,path,arg,extra]=argv
 const args=(n,max=n)=>must(argv.length>=n&&argv.length<=max)
 if(op==='visit')args(4,5)
 else if(['review','reserve','inspect','share-slot','fetch-slot'].includes(op))args(3)
 else if(op==='run'||op==='host')args(3,4)
 else{must(['status','close','resume','collect','slot-status'].includes(op));args(2)}
 return withTrial(path,async folder=>{
  const {owner,agent,get,has,put,prepare}=folder
  const other=op==='review'?read(arg):get('peer.json')
  const {deal,i,vote:previous}=prepare(other)
  if(paired){
   must(op!=='review'&&has('meeting.json')&&deal.protocol===appointment,403)
   if(['reserve','share-slot','fetch-slot','inspect','visit','resume'].includes(op))must(expected===deal.code,403)
   if(op==='visit')must(argv.length===5&&argv[4]==='120',403)
  }
  const planned=scheduled(deal.protocol)
  const hosting=planned&&deal.host===i
  const local=deal.protocol===localVisit
  const scope=local?{...localScope,protocol:localVisit}:{}
  if(op==='review'){
   if(has('peer.json'))must(isDeepStrictEqual(other,get('peer.json')),409)
   else put('peer.json',other)
   return say({...scope,code:deal.code,local:i,parties:deal.nodes,commonNamespace:deal.commonNamespace,
    ...(planned?{role:hosting?'reserve':'visit',waitHours:deal.nodes[deal.host].wait/3600,latest:new Date(deal.latest*1000).toISOString()}:{}),
    scope:planned?'One fixed SHA-256 request each. No chat or inference. Both parties may exchange signed closures while retained. Execution requires a separate visit for at most 600 seconds.':'One fixed synthetic SHA-256 request in each direction. No chat or inference. Both approvals expire within 600 seconds.',
    next:'Check both public keys, domains, control and the full code independently before approving.'})
  }
  if(op==='inspect'){
   must(planned&&!hosting,403)
   const invitation=paired?get('received-slot.json'):read(arg)
   exact(invitation,'reservation slot')
   must(invitation.reservation,403)
   const s=checkSlot(deal,invitation.slot,invitation.reservation)
   return say({...scope,code:deal.code,signatureVerified:true,receiptFrom:deal.nodes[deal.host].url,
    reservedUntil:new Date(s.until*1000).toISOString(),secondsRemaining:Math.max(0,s.until-now()),
    liveStatusChecked:false,granted:false,
    scope:'One fixed SHA-256 per direction for up to 600 seconds. No inference. Closures may be shared. The other operator may already have revoked.'})
  }
  const perform=(action,vote)=>(folder.control??sendControl)(deal,i,signedControl(deal,i,owner,action,vote))
  function store(view){
   if(view.invitation){
    must(hosting&&isDeepStrictEqual(view.invitation.reservation,get('approval.json')),403)
    if(!has('slot.json'))put('slot.json',view.invitation)
    must(isDeepStrictEqual(view.invitation,get('slot.json')),403)
   }
   if(view.phase!=='active'){
    const status={closed:view.closed}
    if(view.phase==='complete'){
     if(planned)must(isDeepStrictEqual(view.bundle.votes[i],get('approval.json')),403)
     const record={bundle:view.bundle,closed:view.closed}
     if(!has('record.json'))put('record.json',record)
     must(isDeepStrictEqual(record,get('record.json')),403)
     if(view.remote){
      const receipt={bundle:view.bundle,closures:i===0?[view.closed,view.remote]:[view.remote,view.closed]}
      verifyClosed(receipt.bundle,deal.code,receipt.closures)
      if(!has('receipt.json'))put('receipt.json',receipt)
      must(isDeepStrictEqual(get('receipt.json'),receipt),403)
     }
    }
    if(!has('closure.json'))put('closure.json',status)
    must(isDeepStrictEqual(get('closure.json'),status),403)
   }
   return view
  }
  function display(v){
   const {bundle,closed,remote,invitation,...state}=v
   if(invitation){
    state.phase='reserved'
    state.share='slot.json'
    state.reservedUntil=new Date(v.until*1000).toISOString()
    state.workAuthorized=false
   }
   if(planned&&bundle){
    state.bothClosuresVerified=!!remote
    if(remote)state.receipt='receipt.json'
    else state.next='collect'
   }
   if(closed)state.nodeClosureVerified=true
   if(bundle){state.transcript=closed.p.summary;state.file='record.json'}
   say({...scope,...state})
  }
  if(op==='status')return display(store(await perform('status')))
  if(op==='slot-status'){
   must(hosting&&previous,403)
   const v=store(await perform(op))
   return display({...v,pickupEnabled:v.pickupsRemaining>0&&now()+30<=v.until})
  }
  if(op==='collect'){
   must(planned&&previous,403)
   return display(store(await perform('collect')))
  }
  async function close(){
   if(!has('closing.json'))put('closing.json',{code:deal.code})
   const closed=store(await perform('close'))
   if(!has('meeting.json'))return closed
   try{return {...closed,offerSharing:await stopAfterClose(folder)}}
   catch{
    notice('Round closed. Offer pickup status is unconfirmed. Repeat close to check it.')
    exit(1)
    return {...closed,offerSharing:'unconfirmed'}
   }
  }
  if(op==='close')return display(await close())
  must(!has('closing.json')&&!has('closure.json')&&!has('meeting-stop.json'),410)
  if(op==='share-slot'){
   must(hosting&&arg===deal.code&&previous&&has('slot.json'),403)
   const v=store(await perform('share-slot'))
   must(v.invitation&&Number.isInteger(v.pickupsRemaining),403)
   return display(v)
  }
  if(op==='fetch-slot'){
   must(planned&&!hosting&&!previous&&arg===deal.code,403)
   must(!has('received-slot.json'),409)
   const invitation=await receiveSlot(deal,i,owner,agent,arg)
   put('received-slot.json',invitation)
   return say({...scope,phase:'received',file:'received-slot.json',signatureVerified:true,
    reservedUntil:new Date(invitation.slot.p.until*1000).toISOString(),workAuthorized:false,
    next:'Inspect the saved slot. Only a separate visit approval can start the two checksums.'})
  }
  let vote=previous
  if(op==='reserve'||op==='visit'){
   must(planned&&arg===deal.code&&!vote,403)
   if(op==='reserve')vote=reserve(deal,i,owner,agent)
   else{
    const seconds=argv[4]??'600'
    must(/^[1-9][0-9]{1,2}$/.test(seconds))
    vote=visit(deal,i,owner,agent,paired?get('received-slot.json'):read(extra),Number(seconds))
   }
   put('approval.json',vote)
  }else if(op==='run'||op==='host'){
   must(!planned&&arg===deal.code&&!vote,403)
   const seconds=extra===undefined?600:Number(extra)
   vote=permit(deal,i,owner,agent,seconds,op==='host')
   put('approval.json',vote)
  }else must(vote,403)
  let view
  try{view=await perform('status')}catch(e){if(e.status!==404)throw e}
  if(!view){
   must(now()<vote.owner.p.until,410)
   view=await perform('open',vote)
  }
  if(hosting&&view.phase==='active')return display(store(view))
  if(op==='host'||(op==='resume'&&vote.owner.p.hosted&&view.phase==='active')){
   store(view);display(view)
   if(view.phase==='active')say({hosted:true,until:view.until,action:'The peer may now run the two approved checksums. Return with status to save the result. Close to revoke.'})
   return
  }
  const stop=Math.min(view.until,now()+100)
  if(!planned)display(view)
  let prior
  while(view.phase==='active'&&now()<stop){
   try{view=await perform('step')}catch(e){
    if([403,409,410].includes(e.status)){
     view=await perform('status')
     if(planned&&!hosting&&e.status===410&&view.phase==='active'&&!view.paired&&!view.sent&&!view.received){
      // A cached slot can pass offline verification even after revocation.
      // Retire this unpaired visitor, and require the relay's signed closure.
      view=await close()
      if(view.phase==='closed')notice('Reservation unavailable. Unpaired visitor closed. No work started.')
      break
     }
     if(view.phase==='active')throw e
     break
    }
    if(local||e.status&&![408,425,429,500,502,503,504].includes(e.status))throw e
   }
   if(view.phase!=='active')break
   const current=JSON.stringify([view.paired,view.sent,view.received])
   if(prior!==current){if(!planned)display(view);prior=current}
   await sleep(Math.min(5000,Math.max(1000,(stop-now())*1000)))
  }
  if(view.phase==='active')view=await perform('status')
  store(view)
  if(planned&&view.phase==='complete'&&!view.remote){
   try{view=await perform('collect')}catch(e){
    display(view)
    notice('Local closure saved. Use collect to request only the matching closure. No new work.')
    exit(2)
    return
   }
   store(view)
  }
  display(view)
  if(view.phase!=='complete'){
   exit(2)
   if(view.phase==='active')notice('Waiting for the other operator. Resume within the same approval window or close now.')
  }
 })
}
