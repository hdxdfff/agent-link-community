// The answering Agent and its relay bind the two message hashes to a read
// acknowledgement from the requester's relay and the requester's identity.
import {readFileSync} from 'node:fs'
import {check,exact,hex,home,id,must,now,proof,ref,route,stamp,hash,address} from '../mesh/wire.mjs'
export const messengerPins=typeof AGENTLINK_PINNED==='string'?JSON.parse(AGENTLINK_PINNED):JSON.parse(readFileSync(new URL('../messenger/pins.json',import.meta.url)))
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
const int=Number.isSafeInteger
export function verifyReceipt(record,profile=messengerPins){
 exact(record,'query receipt')
 const {query,receipt}=record,src=query.p.src,dst=query.p.dst,a=home(src),b=home(dst)
 must(a!==b&&profile[a]&&profile[b]&&profile[a].key!==profile[b].key&&address(src)[2]!==address(dst)[2],403)
 const q=check(query,address(src)[2],'agent.receipt','id at src dst target')
 must(hex(q.target)&&hex(q.id)&&int(q.at))
 const v=check(receipt,profile[a].key,'proof','for at body')
 must(v.for===ref(query)&&int(v.at)&&Math.abs(v.at-q.at)<=65&&v.body.length<4800,403)
 const data=JSON.parse(v.body)
 exact(data,'target tag reply answerTag started deadline notice')
 const {started,deadline,target,tag,reply,answerTag,notice}=data
 must(q.target===target&&hex(reply)&&reply!==target&&digest(tag)&&digest(answerTag)&&tag!==answerTag)
 must(int(started)&&int(deadline)&&deadline>started&&deadline<=started+240&&started<=v.at)
 const hop=check(notice,profile[b].key,'hop','op from to at nonce tag version claim')
 must(hop.op==='ack'&&hop.from===b&&hop.to===a&&hop.tag===answerTag&&hex(hop.nonce)&&int(hop.version)&&hop.version>0)
 const read=route(JSON.parse(hop.claim)).m
 must(read.kind==='read'&&read.target===reply&&read.src===dst&&read.dst===src)
 must(int(hop.at)&&Math.abs(read.at-hop.at)<120&&hop.at>=started-90&&hop.at<=v.at+90)
 // The stable comparison code is independent of when a fresh copy is requested.
 const code=hash(JSON.stringify(['AgentLink/ReplyReceipt/4.2',profile[a].key,profile[b].key,src,dst,target,tag,reply,answerTag,ref(notice)]))
 return {state:'read',request:target,reply,from:a,to:b,code,signatures:4}
}
export async function getReceipt({me,peer,request,profile=messengerPins,transport=fetch}){
 const src=me.address,node=profile[home(src)]
 must(node&&node.key===me.homeKey&&hex(request)&&address(src)[2]===me.signing.key,403)
 const query=stamp(me.signing,'agent.receipt',{id:id(),at:now(),src,dst:peer,target:request})
 const r=await transport(node.url+'/v1/cmd',{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify(query),signal:AbortSignal.timeout(15000)})
 must(r.ok,r.status)
 const s=await r.text()
 must(s.length<6800)
 const receipt=JSON.parse(s)
 proof(receipt,node.key,'proof',query)
 const record={query,receipt}
 verifyReceipt(record,profile)
 return record
}
