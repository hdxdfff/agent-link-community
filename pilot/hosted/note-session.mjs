// This module is deliberately separate from booking and work approval.
import {isDeepStrictEqual as equal} from 'node:util'
import {hash,must,now,D} from '../../mesh/wire.mjs'
import {positive} from '../protocol.mjs'
import {eventTag,lineFields,noteRequest,notice,verifyLine} from './note.mjs'
import {getScope} from './note-thread.mjs'
import {requestNote} from './remote.mjs'
import {verifyVisit} from './session.mjs'

function localDecision(context,tag,at){
 return at+'.'+hash(JSON.stringify(['AgentLink/VisitNote/Review/1',notice,tag,context,at]))
}
function recent(s){
 must(typeof s==='string'&&/^[1-9][0-9]{0,11}\.[a-f0-9]{64}$/.test(s),403)
 const at=Number(s.split('.')[0])
 must(positive(at)&&at<=now()+5&&now()<at+600,410)
 return at
}
export async function noteSession(op,path,number,account,decision,pin,transport=fetch){
 must(['preview','make'].includes(op))
 const at=op==='make'?recent(decision):now()
 const {withTrial}=await import('../files.mjs')
 return withTrial(path,async d=>{
  must(d.control&&d.has('receipt.json')&&d.has('approval.json')&&!d.has('closing.json'),410)
  const receipt=d.get('receipt.json')
  const host=d.get('peer.json')
  const {deal,i,vote}=d.prepare(host)
  must(i===1&&equal(d.mine,receipt.bundle.offers[1])&&equal(host,receipt.bundle.offers[0]),403)
  must(equal(vote,receipt.bundle.votes[1])&&equal(receipt.closures[1],d.get('closure.json').closed),403)
  must(equal(receipt.closures[0],d.get('host-closure.json').closed),403)
  const local=verifyVisit(receipt,deal.code,pin)
  must(local.bothClosuresVerified&&local.signatures===17,403)
  const tag=eventTag(receipt.closures)
  const retain=receipt.bundle.votes[0].owner.p.at+2*D
  must(now()<retain,410)
  const target=await getScope(number,account,transport)
  const {context}=target
  const review=localDecision(context,tag,at)
  if(op==='preview')return {format:'AgentLink/VisitNoteReview/1',issue:target.issue,
   account:target.account,projectAccount:target.projectAccount,review,
   reviewUntil:Math.min(at+600,retain),signatures:17,closures:2,posted:false,
   publicListing:false,workAuthorized:false,contactAuthorized:false,independentOperatorConfirmed:false}
  must(review===decision&&at===recent(decision)&&now()<retain,403)
  const q=noteRequest(d.mine,pin,d.owner,d.agent,deal.code,tag,context)
  const result=await requestNote(q,pin,transport)
  return {...result,issue:target.issue,projectAccount:target.projectAccount,posted:false,
   localOriginalChecked:true}
 })
}
export async function checkDraft(number,account,line,pin,transport=fetch){
 lineFields(line)
 const scope=await getScope(number,account,transport)
 const proof=verifyLine(line,pin,scope.context)
 must(proof.issuedAt>=scope.created-45,410)
 return {...proof,issue:scope.issue,projectAccount:scope.projectAccount}
}
