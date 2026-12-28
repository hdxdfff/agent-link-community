// Optional disclosure after a public visit. A note reports one historical
// event. It never admits work, registers an identity or permits contact.
import {address,check,D,exact,hash,hex,id,must,now,raw,ref,stamp} from '../../mesh/wire.mjs'
import {digest,positive,verifyClosed} from '../protocol.mjs'
import {candidate,pair,pins,policy,schedule} from './policy.mjs'

export const notePath='/v1/visit/note'
export const notice=hash(JSON.stringify(['AgentLink/VisitNote/1',policy,
 'one completed visit','one thread','no contact, listing, work or independence claim']))
const noteType='trial.desk.visit-note'
const fields='at until context tag notice service'
const label='ALVN1'

// No raw code, operator or agent keys, signature transcript or username
// appears in the shareable line. A note is still linkable within the issue.
export function eventTag(closures){
 return hash(JSON.stringify(['AgentLink/VisitEvent/1',...closures.map(ref)]))
}
export function describe(note,pin,context,time=now()){
 pins(pin)
 const p=check(note,pin.key,noteType,fields)
 must(p.notice===notice&&p.service===pin.owner&&p.context===context,403)
 must(digest(context)&&digest(p.tag)&&positive(p.at)&&positive(p.until)&&positive(time))
 must(p.at<=time+45&&time<p.until&&p.until>p.at&&p.until-p.at<=D,410)
 return {format:'AgentLink/VisitNote/1',issuedAt:p.at,expires:p.until,tag:p.tag,
  relayAttested:true,publicRelays:1,checksPerSide:1,modelCalls:0,fullReceiptVerified:false,
  authorMatched:false,independentOperatorConfirmed:false,workAuthorized:false,
  contactAuthorized:false,publicListing:false}
}
export function display(note){
 const p=note.p
 return [label,p.at,p.until,p.tag,note.sig].join('.')
}
export function lineFields(line){
 must(typeof line==='string'&&line.length<=190)
 const [head,issued,deadline,tag,sig]=line.split('.')
 const at=Number(issued),until=Number(deadline)
 must(head===label&&positive(at)&&positive(until)&&digest(tag))
 raw(sig,64)
 must([head,at,until,tag,sig].join('.')===line)
 return {at,until,tag,sig}
}
export function verifyLine(line,pin,context,time=now()){
 const {at,until,tag,sig}=lineFields(line)
 const note={p:{kind:noteType,key:pin.key,service:pin.owner,notice,context,tag,at,until},sig}
 return describe(note,pin,context,time)
}
export function noteRequest(offer,pin,owner,agent,code,tag,context){
 const request=stamp(owner,'trial.desk.note-intent',{id:id(),at:now(),code,context,notice,tag,
  binding:ref(offer.binding),relay:pin.key,service:pin.owner})
 const agentProof=stamp(agent,'trial.desk.note-approval',{request:ref(request)})
 const q={offer,request,agentProof}
 validateRequest(q,pin)
 return q
}
function validateRequest(q,pin){
 pins(pin)
 exact(q,'offer request agentProof')
 const n=candidate(q.offer)
 const p=check(q.request,n.owner,'trial.desk.note-intent','at id code context notice tag binding relay service')
 const sig=check(q.agentProof,address(n.agent)[2],'trial.desk.note-approval','request')
 must(p.binding===ref(q.offer.binding)&&p.notice===notice&&sig.request===ref(q.request),403)
 must(p.service===pin.owner&&p.relay===pin.key,403)
 must(hex(p.id)&&digest(p.code)&&digest(p.tag)&&digest(p.context))
 must(positive(p.at)&&Math.abs(now()-p.at)<=45&&p.at>=n.at-45,408)
 return {p,n}
}
export function readNoteResponse(q,pin,packet){
 const {p}=validateRequest(q,pin)
 exact(packet,'note ack')
 const a=check(packet.ack,pin.key,'trial.desk.note-ack','at request approval note')
 must(positive(a.at)&&Math.abs(now()-a.at)<=45&&a.at>=p.at-45,408)
 must(a.request===ref(q.request)&&a.approval===ref(q.agentProof)&&a.note===ref(packet.note),403)
 const report=describe(packet.note,pin,p.context)
 must(report.tag===p.tag,403)
 return {line:display(packet.note),...report}
}

// Called only inside the existing storage transaction, with the same
// deployment pins and rate limits. A new nonce may retrieve the same note,
// but may not extend its lifetime or choose a second recipient.
export function issueNote(node,pin,q){
 const {p,n}=validateRequest(q,pin)
 must(!node.db('SELECT 1 FROM used WHERE id=?',p.id).length,409)
 const b=node.db('SELECT * FROM bookings WHERE binding=?',p.binding)[0]
 must(b&&b.owner===n.owner&&b.code===p.code,403)
 const r=node.load(b.code,true)
 const at=now()
 must(r.phase==='complete'&&r.side===0&&r.remote&&r.closed&&r.retain>at&&b.at+2*D>at,410)
 const d=pair(r.offers[1],r.offers[0],pin)
 must(d.code===p.code&&ref(r.offers[1].binding)===p.binding&&d.nodes[1].owner===n.owner,403)
 const closures=[r.closed,r.remote]
 const result=verifyClosed(node.bundle(r),p.code,closures)
 must(result.signatures===17&&result.closures===2&&result.activeSeconds<=schedule.workSeconds,403)
 must(p.tag===eventTag(closures),403)
 if(!r.note){
  const until=Math.min(at+D,r.retain,b.at+2*D)
  must(until>at,410)
  r.note=stamp(node.key,noteType,{at,until,context:p.context,tag:p.tag,notice,service:pin.owner})
  node.write(r)
 }
 must(r.note.p.context===p.context&&r.note.p.tag===p.tag,409)
 describe(r.note,pin,p.context,at)
 node.db('INSERT INTO used VALUES(?,?)',p.id,p.at)
 return {note:r.note,ack:stamp(node.key,'trial.desk.note-ack',{at,request:ref(q.request),
  approval:ref(q.agentProof),note:ref(r.note)})}
}
