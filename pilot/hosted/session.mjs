// One visitor profile across named rounds. Per-profile SQLite locking and
// the original immutable approvals are shared with the manual operator CLI.
import {existsSync} from 'node:fs'
import {dirname,basename,resolve,join} from 'node:path'
import {isDeepStrictEqual as equal} from 'node:util'
import {exact,must,now} from '../../mesh/wire.mjs'
import {read} from '../read.mjs'
import {signedControl} from '../client.mjs'
import {receiveSlot} from '../pickup.mjs'
import {localScope,localVisit,visit,verifyClosed,digest} from '../protocol.mjs'
import {url,visitor,policy,intent,pair,inspectInvitation,candidate} from './policy.mjs'
import {readInfo,sendIntent} from './remote.mjs'

export const seconds=120
const output=Object.freeze({...localScope,protocol:localVisit,projectService:true,modelCalls:0,
 workAuthorized:false,publicListing:false})
function checkPath(path){
 must(typeof path==='string'&&path.length>0)
 const folder=resolve(path)
 must(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,55}$/.test(basename(folder)))
 must(!['.','..'].includes(basename(path))&&dirname(folder)!==process.cwd()&&dirname(folder)!==dirname(dirname(folder)),400)
 return folder
}
export function verifyVisit(receipt,code,pin){
 exact(receipt,'bundle closures')
 const r=verifyClosed(receipt.bundle,code,receipt.closures)
 const [host,guest]=receipt.bundle.offers
 const review=pair(guest,host,pin)
 must(review.code===code&&r.activeSeconds<=180,403)
 return {...output,phase:'complete',bothClosuresVerified:true,signatures:r.signatures,closures:r.closures,
  summary:r.summary,waitingSeconds:r.waitingSeconds,activeSeconds:r.activeSeconds}
}
function once(d,k,v){
 if(!d.has(k))d.put(k,v)
 must(equal(d.get(k),v),409)
}
async function query(d,pin,op,code=''){
 const request=intent(d.mine,pin,d.owner,d.agent,op,code)
 const {view}=await sendIntent(request,pin)
 if(view.closed)once(d,'host-closure.json',{closed:view.closed})
 return view
}
export async function book(path,pin){
 const p=checkPath(path),root=dirname(p)
 const {createVisitor,offerFromLocal,withTrial,directory}=await import('../files.mjs')
 if(!existsSync(root))createVisitor(root,visitor)
 const identity=read(join(directory(root),'node.json'),true)
 must(identity.name===visitor&&identity.local===true,403)
 if(!existsSync(p))offerFromLocal(p,url)
 return withTrial(p,async d=>{
  must(d.control,403)
  candidate(d.mine)
  must(!d.has('closure.json')&&!d.has('closing.json')&&!d.has('approval.json')&&!d.has('host-closure.json'),410)
  if(d.has('peer.json'))pair(d.mine,d.get('peer.json'),pin)
  // A saved invitation never requests another pickup, including on retry.
  if(!d.has('peer.json')){
   must((await readInfo(pin)).open,503)
   const r=await query(d,pin,'reserve')
   once(d,'peer.json',r.offer)
   once(d,'project-wait.json',{code:r.code,until:r.until,policy})
  }
  const peer=d.get('peer.json')
  const deal=pair(d.mine,peer,pin)
  const {code}=deal
  const meta=d.has('project-wait.json')?d.get('project-wait.json'):await query(d,pin,'reserve')
  must(meta.code===code,403)
  const until=meta.until
  once(d,'project-wait.json',{code,until,policy})
  must(now()+30<=until,410)
  if(!d.has('received-slot.json')){
   const ticket=await receiveSlot(deal,1,d.owner,d.agent,code)
   inspectInvitation(deal,ticket,until)
   once(d,'received-slot.json',ticket)
  }
  inspectInvitation(deal,d.get('received-slot.json'),until)
  const status=await query(d,pin,'status',code)
  must(status.phase==='active'&&!status.paired&&status.until===until,410)
  return {...output,phase:'reserved',code,host:url,checksPerSide:1,maximumSeconds:seconds,
   expires:new Date(until*1000).toISOString(),approvalSigned:false}
 })
}
export async function session(path,pin,op,code){
 must(['approve','resume','status','stop','collect'].includes(op))
 const {withTrial}=await import('../files.mjs')
 return withTrial(checkPath(path),async d=>{
  must(d.control,403)
  const peer=d.get('peer.json')
  const deal=pair(d.mine,peer,pin)
  const saved=d.prepare(peer)
  must(saved.i===1&&saved.deal.code===deal.code,403)
  let approval=saved.vote
  const local=(action,v)=>d.control(deal,1,signedControl(deal,1,d.owner,action,v))
  function keep(v){
   if(v.closed)once(d,'closure.json',{closed:v.closed})
   if(v.phase==='complete'){
    must(approval&&equal(v.bundle.votes[1],approval),403)
    once(d,'record.json',{bundle:v.bundle,closed:v.closed})
    if(v.remote){
     const receipt={bundle:v.bundle,closures:[v.remote,v.closed]}
     const checked=verifyVisit(receipt,deal.code,pin)
     once(d,'host-closure.json',{closed:v.remote})
     once(d,'receipt.json',receipt)
     return checked
    }
   }
   return {...output,phase:v.phase,bothClosuresVerified:false,
    approvalSigned:!!approval||d.has('approval.json')}
  }
  if(op==='approve'){
   must(digest(code)&&code===deal.code,403)
   must(!approval&&!d.has('closure.json')&&!d.has('closing.json'),409)
  }
  if(d.has('receipt.json'))return verifyVisit(d.get('receipt.json'),deal.code,pin)
  if(op==='stop'){
   // Tombstone first, even if this profile has never signed a visit.
   once(d,'closing.json',{code:deal.code})
   const view=keep(await local('close'))
   if(view.bothClosuresVerified)return view
   const remote=await query(d,pin,'withdraw',deal.code)
   return {...view,hostPhase:remote.phase,hostStopVerified:remote.phase==='closed',localStopSaved:true}
  }
  const blocked=d.has('closing.json')
  if(blocked&&op!=='status')must(false,410)
  let localView
  try{localView=await local('status')}catch(e){if(e.status!==404)throw e}
  if(op==='status'){
   const v=localView?keep(localView):{...output,phase:approval?'approval-saved':'unstarted',
    approvalSigned:!!approval,bothClosuresVerified:false}
   if(v.bothClosuresVerified)return v
   const remote=await query(d,pin,'status',deal.code)
   return {...v,hostPhase:remote.phase,localStopSaved:blocked,
    hostStopVerified:remote.phase==='closed',expires:new Date(remote.until*1000).toISOString()}
  }
  must(!blocked,410)
  if(op==='collect'){
   must(localView?.phase==='complete',409)
   if(localView.remote)return keep(localView)
   must(!d.has('host-closure.json')||d.get('host-closure.json').closed.p.state==='complete',410)
   return keep(await local('collect'))
  }
  if(op==='resume')must(approval,403)
  must(!d.has('closure.json')&&!d.has('host-closure.json')&&(!localView||localView.phase==='active'),410)
  const wait=d.get('project-wait.json')
  exact(wait,'code policy until')
  must(wait.code===deal.code&&wait.policy===policy,403)
  const ticket=d.get('received-slot.json')
  inspectInvitation(deal,ticket,wait.until)
  if(approval)must(equal(approval.slot,ticket.slot)&&approval.owner.p.until-approval.owner.p.at<=seconds,403)
  must(now()<(approval?.owner.p.until??wait.until),410)
  const remote=await query(d,pin,'status',deal.code)
  must(remote.phase==='active'&&remote.until<=wait.until,410)
  must(!remote.paired||(approval&&remote.until===approval.owner.p.until),409)
  must((await readInfo(pin)).open,503)
  const v=approval??visit(deal,1,d.owner,d.agent,ticket,seconds)
  once(d,'approval.json',v)
  approval=v
  if(!localView)await local('open',v)
  const answer=await local('step')
  const result=keep(answer)
  if(answer.phase==='complete'&&!answer.remote)return keep(await local('collect'))
  return result
 })
}
