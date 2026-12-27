// An opt-in transfer of the existing appointment file. No new work grant.
// Both visitor keys must authorize a fresh, single-use response key. The
// host signs the encrypted answer. The original reservation remains intact.
import nacl from '../mesh/vendor/nacl-fast.cjs'
import {Buffer} from 'node:buffer'
import {address,check,exact,hex,id,must,now,raw,ref,stamp} from '../mesh/wire.mjs'
import {appointment,checkSlot,digest,positive,validOrigin} from './protocol.mjs'

export const pickupLimit=4
const text=b=>Buffer.from(b).toString('base64url')
const strictJson=bytes=>{
 const s=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
 const o=JSON.parse(s)
 must(JSON.stringify(o)===s,403)
 return o
}
function parties(deal){
 must(deal.protocol===appointment&&(deal.host===0||deal.host===1),403)
 return [deal.nodes[deal.host],deal.nodes[1-deal.host]]
}

export function waiting(deal,r){
 parties(deal)
 must(r.phase==='active'&&r.code===deal.code&&r.side===deal.host&&r.slot&&r.votes[r.side]&&
      !r.votes[1-r.side]&&!r.sent&&!r.legs.some(Boolean),409)
 const s=checkSlot(deal,r.slot,r.votes[r.side])
 must(s.until===r.until&&s.at<=now()&&now()+30<=r.until,410)
}

export function createPickup(deal,side,owner,agent){
 const [host,visitor]=parties(deal)
 must(side===1-deal.host&&owner.key===visitor.owner&&agent.key===address(visitor.agent)[2],403)
 must(now()>=deal.earliest-45&&now()+30<=deal.latest,410)
 const reply=nacl.box.keyPair()
 const want=stamp(owner,'trial.pickup',{id:id(),code:deal.code,side,host:host.key,at:now(),reply:text(reply.publicKey)})
 const consent=stamp(agent,'trial.pickup.confirm',{request:ref(want)})
 const message={want,consent}
 verifyPickup(deal,message)
 return {message,reply}
}

export function verifyPickup(deal,message){
 const [host,visitor]=parties(deal)
 exact(message,'want consent')
 const {want,consent}=message
 const p=check(want,visitor.owner,'trial.pickup','id code side host at reply')
 const c=check(consent,address(visitor.agent)[2],'trial.pickup.confirm','request')
 must(p.code===deal.code&&p.side===1-deal.host&&p.host===host.key&&c.request===ref(want)&&hex(p.id),403)
 raw(p.reply)
 must(positive(p.at)&&Math.abs(now()-p.at)<=45&&now()+30<=deal.latest,408)
 return p
}

export function encryptPickup(node,message,invitation){
 const keys=nacl.box.keyPair()
 try{
  const nonce=nacl.randomBytes(nacl.box.nonceLength)
  const bytes=Buffer.from(JSON.stringify(invitation))
  must(bytes.length<4096,413)
  const box=nacl.box(bytes,nonce,raw(message.want.p.reply),keys.secretKey)
  return stamp(node,'trial.pickup.result',{at:now(),request:ref(message.want),confirm:ref(message.consent),
   sender:text(keys.publicKey),nonce:text(nonce),box:text(box)})
 }finally{keys.secretKey.fill(0)}
}

export function openPickup(deal,request,envelope){
 const [host]=parties(deal)
 const {message,reply}=request
 const q=verifyPickup(deal,message)
 must(text(reply.publicKey)===q.reply,403)
 const p=check(envelope,host.key,'trial.pickup.result','at request confirm sender nonce box')
 must(p.request===ref(message.want)&&p.confirm===ref(message.consent),403)
 must(positive(p.at)&&Math.abs(p.at-now())<=45&&p.at>=q.at-45,408)
 must(typeof p.box==='string'&&p.box.length>24&&p.box.length<5600,403)
 const encrypted=Buffer.from(p.box,'base64url')
 must(text(encrypted)===p.box,403)
 const bytes=nacl.box.open(encrypted,raw(p.nonce,24),raw(p.sender),reply.secretKey)
 must(bytes,403)
 const doc=strictJson(bytes)
 exact(doc,'reservation slot')
 must(doc.reservation,403)
 const slot=checkSlot(deal,doc.slot,doc.reservation)
 must(p.at>=slot.at&&p.at+30<=slot.until&&slot.at<=now()&&now()+30<=slot.until,410)
 return doc
}

async function readReply(res){
 must(res.status===200&&!res.redirected,res.status>=400?res.status:403)
 must(res.headers.get('content-type')?.split(';')[0].trim()==='application/json'&&res.body,403)
 const parts=[]
 let size=0
 for await(const chunk of res.body){
  size+=chunk.byteLength
  must(size<=6800,413)
  parts.push(chunk)
 }
 return strictJson(Buffer.concat(parts))
}

// Deliberately separate from visit. Do not poll, follow redirects, fall back
// to an unsigned file, or use an address chosen by the incoming message.
export async function receiveSlot(deal,i,owner,agent,expected,transport=fetch){
 must(digest(expected)&&expected===deal.code,403)
 const [host]=parties(deal)
 const origin=validOrigin(host.url)
 const req=createPickup(deal,i,owner,agent)
 try{
  const res=await transport(origin+'/v1/pilot/slot',{method:'POST',redirect:'error',
   headers:{'content-type':'application/json'},credentials:'omit',cache:'no-store',
   body:JSON.stringify(req.message),signal:AbortSignal.timeout(12000)})
  if(res.status!==200)await res.body?.cancel()
  return openPickup(deal,req,await readReply(res))
 }finally{req.reply.secretKey.fill(0)}
}
