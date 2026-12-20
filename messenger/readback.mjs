// Recover the first *existing* read from the sending relay. No message,
// read command, user input or service request is carried by this operation.
import {address,check,exact,hex,home,must,now,ref,route} from '../mesh/wire.mjs'

export const readbackProfile=Object.freeze({version:1,textOnly:true,firstRead:true})
// Separate query kind and hop. Never reinterpret a text record as a service read.
export const checksumReadbackProfile=Object.freeze({version:1,mask:12,firstRead:true})
const op=service=>service?'service.readback':'readback'
const positive=n=>Number.isSafeInteger(n)&&n>0
const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
const fields='src dst id at relay rev until target tag intent repair'
const hop='op from to at nonce tag version claim'

function parse(cmd,service){
 const [,from,key,box]=address(cmd?.p?.src)
 const p=check(cmd,key,'contact.'+op(service),service?fields+' part':fields)
 if(service)must(p.part==='request'||p.part==='result')
 const [,to,signer,enc]=address(p.dst)
 must(from!==to&&key!==signer&&box!==enc,403)
 must(hex(p.id)&&hex(p.target)&&p.target!==p.id&&digest(p.tag)&&digest(p.intent),400)
 must(positive(p.at)&&positive(p.rev)&&positive(p.until)&&
      (p.repair===0||p.repair===1),400)
 fresh(p)
 return p
}
function fresh(p){
 must(Math.abs(now()-p.at)<60&&p.until>now(),410)
}

function inbound(h,p,service){
 fresh(p)
 must(home(p.src)===h.self&&p.relay===h.key.key&&h.peer(home(p.dst)).key!==p.relay,403)
 const kind=service?p.part:'text'
 const g=h.permit(p.src,p.dst,kind,p.rev)
 must(g.mask===(service?12:1)&&g.until===p.until,403)
 const r=h.one("SELECT * FROM mail WHERE id=? AND dir='in' AND src=? AND dst=? AND kind=?",
  p.target,p.dst,p.src,kind)
 must(r&&r.local===p.rev&&r.tag===p.tag&&['delivered','read'].includes(r.state),403)
 h.valid(r)
 return r
}

// Remote end. The ACK stored on the sender's outgoing row is immutable.
// Only compare it to a supplied digest. Never reveal another device's read ID.
export function observeRead(h,input){return observe(h,input,false)}
export function observeChecksumRead(h,input){return observe(h,input,true)}
function observe(h,input,service){
 exact(input,'q msg')
 const {q,msg}=input,p=parse(msg,service)
 const from=home(p.src),other=h.peer(from).key
 must(other===p.relay&&other!==h.key.key&&home(p.dst)===h.self,403)
 const s=check(q,other,'hop',hop)
 must(s.op===op(service)&&s.from===from&&s.to===h.self&&s.tag===ref(msg)&&
      s.version===p.rev&&s.claim===''&&hex(s.nonce),403)
 must(positive(s.at)&&Math.abs(s.at-now())<60,408)
 const r=h.one("SELECT * FROM mail WHERE id=? AND dir='out' AND src=? AND dst=? AND kind=?",
  p.target,p.dst,p.src,service?p.part:'text')
 must(r&&r.tag===p.tag&&r.remote===p.rev&&['queued','delivered','read'].includes(r.state),403)
 const g=h.valid(r)
 must(g.mask===(service?12:1),403)
 let match='pending'
 if(r.state==='read'){
  must(r.notice,403)
  const n=check(JSON.parse(r.notice),other,'hop',hop)
  must(n.from===from&&n.to===h.self&&n.op==='ack'&&hex(n.nonce)&&n.tag===r.tag&&
       n.version===p.rev&&positive(n.at),403)
  const ack=JSON.parse(n.claim),{m}=route(ack)
  must(m.kind==='read'&&m.src===p.src&&m.dst===p.dst&&m.target===p.target&&
       Math.abs(m.at-n.at)<120,403)
  match=ref(ack)===p.intent?'confirmed':'different'
 }
 fresh(p)
 h.slots.later.remember(msg)
 return h.reply(q,{target:r.id,tag:r.tag,match,expires:r.until})
}

export async function readback(h,cmd){return reconcile(h,cmd,false)}
export async function checksumReadback(h,cmd){return reconcile(h,cmd,true)}
async function reconcile(h,cmd,service){
 const p=parse(cmd,service),dest=home(p.dst)
 inbound(h,p,service)
 h.slots.later.remember(cmd)
 const result=await h.cross(dest,op(service),cmd,p.rev)
 const {q,receipt,data}=result
 const link=check(q,h.key.key,'hop',hop)
 must(link.op===op(service)&&link.from===h.self&&link.to===dest&&link.tag===ref(cmd)&&
      link.version===p.rev&&link.claim===''&&hex(link.nonce)&&positive(link.at)&&Math.abs(link.at-now())<60,403)
 const signed=check(receipt,h.peer(dest).key,'proof','for at body')
 must(signed.for===ref(q)&&signed.body===JSON.stringify(data)&&positive(signed.at)&&Math.abs(signed.at-now())<60,403)
 exact(data,'target tag match expires')
 must(data.target===p.target&&data.tag===p.tag&&positive(data.expires)&&
      data.expires<=p.until&&data.expires>now()&&
      ['pending','confirmed','different'].includes(data.match),403)
 const local=inbound(h,p,service) // A withdrawal can occur while awaiting the peer.
 must(data.expires<=local.until&&!(data.match==='pending'&&local.state==='read'),409)
 let recorded=local.state==='read'
 // Only the exact first signed intent can repair an interrupted return hop.
 // Re-reading a proof with repair=0 cannot change delivery state.
 if(p.repair===1&&data.match==='confirmed'&&!recorded){
  h.db("UPDATE mail SET state='read' WHERE id=? AND dir='in' AND state='delivered'",p.target)
  h.signal(p.src)
  recorded=true
 }
 return h.reply(cmd,{hop:q,witness:receipt,recorded:recorded?1:0})
}
