#!/usr/bin/env node
import {setTimeout as sleep} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {join} from 'node:path'
import {read,save,station,createNode,createVisitor,offerFromLocal,offer,withTrial,directory} from './files.mjs'
import {verifyAfterClose} from './after-close.mjs'
import {exact,must,now} from '../mesh/wire.mjs'
import {permit,verifyClosed,scheduled,localVisit,localScope,reserve,visit,checkSlot} from './protocol.mjs'
import {signedControl,sendControl} from './client.mjs'
import {receiveSlot} from './pickup.mjs'
import {stopAfterClose} from './meet-client.mjs'
const [op,path,arg,extra]=process.argv.slice(2)
const args=(n,max=n)=>must(process.argv.length>=n+2&&process.argv.length<=max+2)
const say=data=>console.log(JSON.stringify(data,null,2))
const help=[
 'node pilot/cli.mjs sample',
 'node pilot/cli.mjs sample-appointment',
 'node pilot/cli.mjs init NEW_OPERATOR_DIR NAME',
 'node pilot/cli.mjs init-local NEW_PRIVATE_DIR NAME',
 'node pilot/cli.mjs offer-local-host HOST/NEW_ROUND OWN_ORIGIN WAIT_HOURS_1_TO_12',
 'node pilot/cli.mjs offer-local-visit LOCAL/NEW_ROUND AGREED_HOST_ORIGIN',
 'node pilot/cli.mjs offer OPERATOR/NEW_ROUND OWN_ORIGIN',
 'node pilot/cli.mjs offer-wait OPERATOR/NEW_ROUND OWN_ORIGIN WAIT_HOURS_1_TO_12',
 'node pilot/cli.mjs offer-visit OPERATOR/NEW_ROUND OWN_ORIGIN',
 'node pilot/cli.mjs reserve OPERATOR/ROUND APPROVED_CODE',
 'node pilot/cli.mjs share-slot HOST/ROUND APPROVED_CODE',
 'node pilot/cli.mjs slot-status HOST/ROUND',
 'node pilot/cli.mjs fetch-slot VISITOR/ROUND APPROVED_CODE',
 'node pilot/cli.mjs inspect OPERATOR/ROUND SLOT.json',
 'node pilot/cli.mjs visit OPERATOR/ROUND APPROVED_CODE SLOT.json [30..600 seconds]',
 'node pilot/cli.mjs collect OPERATOR/ROUND',
 'node pilot/cli.mjs history HOST/ROUND VISITOR_RECORD.json APPROVED_CODE',
 'node pilot/cli.mjs receipt RECEIPT.json APPROVED_CODE',
 'node pilot/cli.mjs review OPERATOR/ROUND PARTNER_OFFER.json',
 'node pilot/cli.mjs run OPERATOR/ROUND APPROVED_CODE [30..600 seconds]',
 'node pilot/cli.mjs host OPERATOR/ROUND APPROVED_CODE [30..600 seconds]',
 'node pilot/cli.mjs resume OPERATOR/ROUND',
 'node pilot/cli.mjs status OPERATOR/ROUND',
 'node pilot/cli.mjs close OPERATOR/ROUND',
 'node pilot/cli.mjs verify MY_RECORD.json THEIR_RECORD.json APPROVED_CODE'
].join('\n')
function compare(a,b,code){
 for(const r of [a,b])exact(r,'bundle closed')
 must(isDeepStrictEqual(a.bundle,b.bundle),403)
 const closures=[a.closed,b.closed].sort((x,y)=>x.p.side-y.p.side)
 say(verifyClosed(a.bundle,code,closures))
}
async function main(){
 if(!op||op==='help'||op==='--help'){console.log(help);return}
 if(op==='sample-appointment'){
  args(1)
  const record=read(fileURLToPath(new URL('./appointment.json',import.meta.url)))
  return say(verifyClosed(record.bundle,'1d35a9d9d2be603cfe0dbaa286d2dc80c34a3adccff4db5a9de4db0927b32193',record.closures))
 }
 if(op==='sample'){
  args(1)
  const sample=read(fileURLToPath(new URL('./sample.json',import.meta.url)))
  return say(verifyClosed(sample.bundle,sample.code,sample.closures))
 }
 if(op==='history'){
  args(4)
  // This path must never open an operator key, lock, database or connection.
  const dir=directory(path),local={}
  for(const name of ['offer','approval','slot','closing','closure'])local[name]=read(join(dir,name+'.json'),true,true)
  return say(verifyAfterClose(local,read(arg,false,true),extra))
 }
 if(op==='receipt'){
  args(3)
  const r=read(path)
  exact(r,'bundle closures')
  must(scheduled(r.bundle.version),403)
  return say(verifyClosed(r.bundle,arg,r.closures))
 }
 if(op==='verify'){args(4);return compare(read(path),read(arg),extra)}
 if(op==='init'){args(3);return say(createNode(path,arg))}
 if(op==='init-local'){args(3);return say(createVisitor(path,arg))}
 if(op==='offer-local-visit'){args(3);return say(offerFromLocal(path,arg))}
 if(op==='config'){
  args(3,4)
  save(arg,station(read(path),extra))
  return say({written:arg})
 }
 if(op==='offer'){args(3);return say(await offer(path,arg))}
 if(op==='offer-wait'||op==='offer-local-host'){
  args(4)
  must(/^(?:[1-9]|1[012])$/.test(extra))
  return say(await offer(path,arg,fetch,Number(extra)*3600,op==='offer-local-host'))
 }
 if(op==='offer-visit'){args(3);return say(await offer(path,arg,fetch,0))}
 if(op==='visit')args(4,5)
 else if(['review','reserve','inspect','share-slot','fetch-slot'].includes(op))args(3)
 else if(op==='run'||op==='host')args(3,4)
 else{must(['status','close','resume','collect','slot-status'].includes(op));args(2)}
 return withTrial(path,async folder=>{
  const {owner,agent,get,has,put,prepare}=folder
  const other=op==='review'?read(arg):get('peer.json')
  const {deal,i,vote:previous}=prepare(other)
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
   const invitation=read(arg)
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
    console.error('Round closed. Offer pickup status is unconfirmed. Repeat close to check it.')
    process.exitCode=1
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
    const seconds=process.argv[6]??'600'
    must(/^[1-9][0-9]{1,2}$/.test(seconds))
    vote=visit(deal,i,owner,agent,read(extra),Number(seconds))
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
      if(view.phase==='closed')console.error('Reservation unavailable. Unpaired visitor closed. No work started.')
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
    console.error('Local closure saved. Use collect to request only the matching closure. No new work.')
    process.exitCode=2
    return
   }
   store(view)
  }
  display(view)
  if(view.phase!=='complete'){
   process.exitCode=2
   if(view.phase==='active')console.error('Waiting for the other operator. Resume within the same approval window or close now.')
  }
 })
}
try{await main()}catch(e){
 if(op==='history'){
  console.error('Offline evidence mismatch or incomplete files. Keep the local stop in force.')
 }else console.error('Operator trial not confirmed.',({400:'Check the command and the public files.',403:'Check identities, signatures and the original comparison code.',404:'Record not found.',408:'Check clock.',409:'Trial conflict. Inspect status.',410:'Approval window closed.',429:'Trial limit reached.'})[e.status]||
  ({ENOENT:'File not found.',EEXIST:'Choose a fresh directory or output file.',ERR_SQLITE_ERROR:'Close the other local client first.'})[e.code]||'Check the directory and node connection.')
 if(['run','host','resume','reserve','visit'].includes(op))console.error('Use status to verify current state. Resume reuses the original signed approval. Close to end it.')
 if(op==='fetch-slot')console.error('Check for received-slot.json before retrying. Ask the host to check slot-status. Fetch never signs a visit.')
 if(op==='share-slot')console.error('Use slot-status to check the original reservation. Repeating share-slot cannot extend it or reset its allowance.')
 process.exitCode=1
}
