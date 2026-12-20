// Offline comparison of two relays' signed view of one answer, no model attestation.
import {address,check,exact,hex,home,must,ref} from '../mesh/wire.mjs'
import {digest} from '../assistant/later-protocol.mjs'
const pos=v=>Number.isSafeInteger(v)&&v>0
const compact=s=>{
 must(typeof s==='string'&&s.length<8000)
 const v=JSON.parse(s)
 must(JSON.stringify(v)===s)
 return v
}
function response(message,key,q){
 const p=check(message,key,'proof','for at body')
 must(p.for===ref(q)&&pos(p.at),403)
 return compact(p.body)
}
export function verifyLink(record,expected,profile){
 exact(expected,'booking target reply')
 exact(record,'query receipt')
 const {query,receipt}=record
 const [,from,sender,a]=address(query.p.src),[,to,owner,b]=address(query.p.dst)
 must(from!==to&&sender!==owner&&a!==b&&Object.hasOwn(profile,from)&&Object.hasOwn(profile,to))
 const local=profile[from].key,remote=profile[to].key
 must(local!==remote&&home(query.p.src)===from)
 const p=check(query,sender,'talk.review','id at src dst rev other booking until target reply')
 must(pos(p.at)&&pos(p.until)&&pos(p.rev)&&pos(p.other)&&hex(p.id)&&digest(p.booking))
 must(p.booking===expected.booking&&hex(p.target)&&hex(p.reply)&&p.target!==p.reply&&
  p.target===expected.target&&p.reply===expected.reply,403)
 const result=response(receipt,local,query)
 exact(result,'hop witness')
 const {hop,witness}=result
 const h=check(hop,local,'hop','op from to at nonce tag version claim')
 must(h.op==='review'&&pos(h.at)&&h.from===from&&h.to===to&&hex(h.nonce)&&
  h.tag===ref(query)&&h.version===p.other&&h.claim==='',403)
 const m=response(witness,remote,hop)
 exact(m,'state tag answerTag code')
 const checked=receipt.p.at,seen=witness.p.at
 must(h.at<=checked&&checked<p.until&&seen<p.until&&Math.abs(seen-checked)<60&&
  Math.max(...[h.at,checked,seen].map(t=>Math.abs(t-p.at)))<60&&Math.abs(h.at-seen)<=95)
 must(m.state==='linked'&&digest(m.tag)&&digest(m.answerTag)&&m.tag!==m.answerTag&&
  (m.code===''||digest(m.code)),403)
 return {booking:p.booking,request:p.target,answer:p.reply,questionTag:m.tag,answerTag:m.answerTag,
  readCode:m.code,checkedAt:checked,signatures:4,modelVerified:false}
}
export function checkLinkText(text,expected,profile){
 return verifyLink(compact(text.endsWith('\n')?text.slice(0,-1):text),expected,profile)
}
