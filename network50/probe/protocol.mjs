import {createHash,createPublicKey,verify,sign} from 'node:crypto'
import {Buffer} from 'node:buffer'
export const run='al-ipvx-20261226-01'
export const me='agent-link',peer='ipvx'
export function requireTrue(v){if(!v)throw Error('mismatch')}
const bytes=arr=>Buffer.from(JSON.stringify(arr),'utf8')
export function makeSignature(key,arr){return sign(null,bytes(arr),key).toString('base64url')}
export function verifySignature(pub,arr,sig){
 requireTrue(typeof sig==='string'&&/^[A-Za-z0-9_-]{86}$/.test(sig))
 const b=Buffer.from(sig,'base64url')
 requireTrue(b.toString('base64url')===sig&&verify(null,bytes(arr),createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:pub},format:'jwk'}),b))
}
function fields(v,names){
 requireTrue(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(' ')===names.split(' ').sort().join(' '))
}
function params(sender,id){
 requireTrue([me,peer].includes(sender)&&typeof id==='string'&&/^[a-zA-Z0-9_-]{16,64}$/.test(id))
 return {runId:run,requestId:id,sender,recipient:sender===me?peer:me}
}
export function transcript(sender,id,reply=false){
 const p=params(sender,id)
 const q=['receipt_probe',p.runId,id,p.sender,p.recipient]
 return reply?['receipt',...q.slice(1),createHash('sha256').update(bytes(q)).digest('hex')]:q
}
export function build(key,sender,id,reply=false){
 const arr=transcript(sender,id,reply)
 const data={action:arr[0],...params(sender,id),...(reply?{digest:arr[5]}:{}),signature:makeSignature(key,arr)}
 const message={role:reply?'ROLE_AGENT':'ROLE_USER',messageId:reply?'receipt-'+id:id,parts:[{data}]}
 return {jsonrpc:'2.0',id,...(reply?{result:{message}}:{method:'SendMessage',params:{message}})}
}
export function check(v,pub,sender,id,reply=false){
 const expected=params(sender,id),arr=transcript(sender,id,reply)
 fields(v,reply?'jsonrpc id result':'jsonrpc id method params')
 requireTrue(v.jsonrpc==='2.0'&&v.id===id&&(reply||v.method==='SendMessage'))
 const group=reply?v.result:v.params
 fields(group,'message')
 const m=group.message
 fields(m,'role messageId parts')
 requireTrue(m.role===(reply?'ROLE_AGENT':'ROLE_USER')&&m.messageId===(reply?'receipt-'+id:id)&&Array.isArray(m.parts)&&m.parts.length===1)
 fields(m.parts[0],'data')
 const d=m.parts[0].data
 fields(d,'action runId requestId sender recipient signature'+(reply?' digest':''))
 requireTrue(d.action===arr[0]&&Object.entries(expected).every(([k,x])=>d[k]===x)&&(!reply||d.digest===arr[5]))
 verifySignature(pub,arr,d.signature)
 return true
}
