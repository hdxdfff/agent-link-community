// Offline comparison of both ends of one recorded read. No discovery,
// identity files, relay lookups, plaintext messages or service invocations.
import {lstatSync,readFileSync} from 'node:fs'
import {address,check,exact,hex,must,ref} from '../mesh/wire.mjs'
import {messengerPins} from '../assistant/receipt.mjs'
import {checkReceipt} from './node.mjs'
import {parseDelivery} from './proof.mjs'

const time=t=>Number.isSafeInteger(t)&&t>0&&t<8640000000000
function evidence(s,max){
 must(typeof s==='string'&&Buffer.byteLength(s)<=max)
 const doc=JSON.parse(s)
 must(JSON.stringify(doc)===s)
 return doc
}

export async function checkHandoff(outbound,inbound,code,pins=messengerPins){
 const left=parseDelivery(outbound)
 const delivery=await checkReceipt(left,pins)
 must(delivery.clientRead&&delivery.signatures===4&&delivery.code===code)
 const notice=JSON.parse(left.receipt.p.body).notice.p
 const intent=ref(JSON.parse(notice.claim))
 must(typeof inbound==='string'&&Buffer.byteLength(inbound)<=6400)
 const right=evidence(inbound.trim(),6400)
 exact(right,'query receipt')
 const {query:q,receipt:r}=right
 const {src,dst}=left.query.p
 const [,to,reader,box]=address(dst)
 const [,from,,otherBox]=address(src)
 must(box!==otherBox)
 const local=pins[to].key,remote=pins[from].key
 const p=check(q,reader,'contact.readback','src dst id at relay rev until target tag intent repair')
 must(p.src===dst&&p.dst===src&&p.relay===local&&hex(p.id)&&p.id!==p.target)
 must(p.rev===notice.version&&p.target===delivery.id&&p.tag===delivery.tag&&p.intent===intent)
 must(p.repair===0&&time(p.until)&&time(p.at))
 const a=check(r,local,'proof','for body at')
 must(a.for===ref(q)&&time(a.at))
 const d=evidence(a.body,3900)
 exact(d,'hop witness recorded')
 must(d.recorded===1)
 const h=check(d.hop,local,'hop','op from to at nonce tag version claim')
 must(h.op==='readback'&&h.from===to&&h.to===from&&h.tag===ref(q)&&
      h.version===p.rev&&hex(h.nonce)&&h.claim===''&&time(h.at))
 const b=check(d.witness,remote,'proof','for body at')
 must(b.for===ref(d.hop)&&time(b.at))
 const result=evidence(b.body,420)
 exact(result,'target tag match expires')
 must(result.target===delivery.id&&result.tag===delivery.tag&&result.match==='confirmed')
 must(time(result.expires)&&result.expires===delivery.expires&&result.expires<=p.until)
 must(h.at<=a.at&&Math.abs(a.at-b.at)<60&&Math.abs(h.at-b.at)<60)
 must([a.at,h.at,b.at].every(t=>t<result.expires&&Math.abs(t-p.at)<60))
 must(delivery.readAt<=a.at+90)
 return {id:p.target,tag:p.tag,intent,deliveryCode:delivery.code,signatures:8,
  senderCheckedAt:delivery.checkedAt,recipientCheckedAt:a.at,
  sameFirstRead:true,executionConfirmed:false,offline:true}
}

function file(path,limit){
 const s=lstatSync(path)
 must(s.isFile()&&s.size>0&&s.size<=limit)
 const bytes=readFileSync(path)
 must(bytes.length<=limit)
 return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
}

export function matchFiles(outbound,inbound,code){
 return checkHandoff(file(outbound,12288),file(inbound,6400),code)
}
