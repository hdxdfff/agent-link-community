// A receipt for an existing read request and its one read child. Both homes
// compare the original envelopes. Nothing is queued, read or executed here.
import {address, check, exact, hex, home, must, now, ref, route} from '../mesh/wire.mjs'

export const exchangeReceiptProfile=Object.freeze({version:1,mask:12,requireBothReads:true})
const query='src dst id at relay rev until role request requestTag result resultTag'
const hop='op from to at nonce tag version claim'
const digest=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
const positive=n=>Number.isSafeInteger(n) && n>0
const fresh=at=>must(positive(at) && Math.abs(now()-at)<60,408)

function parse(cmd){
 const [,from,key,box]=address(cmd?.p?.src)
 const p=check(cmd,key,'contact.exchange',query)
 const [,to,signer,enc]=address(p.dst)
 must(from!==to && key!==signer && box!==enc,403)
 must(hex(p.id) && hex(p.request) && hex(p.result) &&
      new Set([p.id,p.request,p.result]).size===3)
 must(digest(p.requestTag) && digest(p.resultTag) && p.requestTag!==p.resultTag)
 must((p.role==='request'||p.role==='result') && positive(p.rev) && positive(p.until))
 fresh(p.at)
 return p
}

function inspect(h,p,local){
 fresh(p.at)
 const own=local?p.src:p.dst,peer=local?p.dst:p.src
 const requester=(p.role==='request')===local
 const otherKey=h.peer(home(peer)).key
 must(home(own)===h.self && p.relay===(local?h.key.key:otherKey) && otherKey!==h.key.key,403)
 const take=(kind,out,parent)=>{
  const src=out?own:peer,dst=out?peer:own
  const row=h.one("SELECT * FROM mail WHERE id=? AND dir=? AND src=? AND dst=? AND state='read'",
    p[kind],out?'out':'in',src,dst)
  must(row && row.kind===kind && row.tag===p[kind+'Tag'] && row.parent===parent,403)
  const packet=JSON.parse(row.packet),{m}=route(packet)
  must(m.kind==='send' && m.type===kind && m.src===src && m.dst===dst && m.id===row.id &&
       m.parent===parent && ref(packet)===row.tag,403)
  return row
 }
 const a=take('request',requester,''),b=take('result',!requester,p.request)
 const g=h.valid(a)
 h.valid(b)
 must(a.local===b.local && g.mask===12,403)
 if(local)must(g.rev===p.rev && g.until===p.until,403)
 const row=requester?a:b
 must(row.notice && positive(row.remote) && (local || row.remote===p.rev),403)
 const notice=JSON.parse(row.notice)
 const n=check(notice,otherKey,'hop',hop)
 must(n.op==='ack' && n.from===home(peer) && n.to===h.self && n.version===row.remote &&
      hex(n.nonce) && n.tag===row.tag && positive(n.at) && n.at<=Math.min(row.until,now())+90,403)
 const claim=JSON.parse(n.claim),{m}=route(claim)
 must(m.kind==='read' && m.src===peer && m.dst===own && m.target===row.id &&
      Math.abs(m.at-n.at)<120,403)
 return {rev:g.rev,until:g.until,mask:g.mask,other:row.remote,ack:ref(notice),readAt:n.at,expires:row.until}
}

export function witnessExchange(h,input){
 exact(input,'q msg')
 const {q,msg}=input,p=parse(msg)
 const from=home(p.src)
 const s=check(q,h.peer(from).key,'hop',hop)
 must(s.op==='exchange' && s.from===from && s.to===h.self && s.tag===ref(msg) &&
      s.version===p.rev && s.claim==='' && hex(s.nonce),403)
 fresh(s.at)
 const view=inspect(h,p,false)
 h.slots.later.remember(msg)
 return h.reply(q,view)
}

export async function observeExchange(h,cmd){
 const p=parse(cmd),dest=home(p.dst)
 inspect(h,p,true)
 h.slots.later.remember(cmd)
 const {q,receipt,data}=await h.cross(dest,'exchange',cmd,p.rev)
 const link=check(q,h.key.key,'hop',hop)
 must(link.op==='exchange' && link.from===h.self && link.to===dest && link.version===p.rev &&
      link.tag===ref(cmd) && hex(link.nonce) && link.claim==='',403)
 fresh(link.at)
 const witness=check(receipt,h.peer(dest).key,'proof','for at body')
 must(witness.for===ref(q) && witness.body===JSON.stringify(data),403)
 fresh(witness.at)
 exact(data,'rev until mask other ack readAt expires')
 const view=inspect(h,p,true) // Re-check if a withdrawal raced the remote observation.
 must(data.mask===12 && data.rev===view.other && data.other===view.rev && digest(data.ack) && data.ack!==view.ack &&
      positive(data.readAt) && positive(data.expires) && positive(data.until) &&
      data.readAt<=Math.min(data.expires,now())+90 && data.expires>now() &&
      Math.max(view.expires,data.expires)<=Math.min(view.until,data.until),403)
 return h.reply(cmd,{view,hop:q,witness:receipt})
}
