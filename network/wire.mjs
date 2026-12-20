import {createPublicKey,createHash,randomBytes,sign,verify,generateKeyPairSync} from 'node:crypto'
import {Buffer} from 'node:buffer'
export const now=()=>Math.floor(Date.now()/1000)
export const nonce=()=>randomBytes(16).toString('hex')
export const hash=s=>createHash('sha256').update(s).digest('hex')
export const need=(v,status=400)=>{if(!v)throw Object.assign(Error('rejected'),{status})}
export function identity(){
 const k=generateKeyPairSync('ed25519')
 return {pub:k.publicKey.export({format:'jwk'}).x,sk:k.privateKey.export({format:'der',type:'pkcs8'}).toString('base64url')}
}
export const hex=s=>typeof s==='string'&&/^[0-9a-f]{32}$/.test(s)
export function raw(s,n){
 need(typeof s==='string'&&s.length<=90)
 const bytes=Buffer.from(s,'base64url')
 need(bytes.length===n&&bytes.toString('base64url')===s)
 return bytes
}
export function shape(o,fields){
 need(o&&typeof o==='object'&&!Array.isArray(o)&&JSON.stringify(Object.keys(o).sort())===JSON.stringify(fields.split(' ').sort()))
}
const wire=p=>Buffer.from('AgentLink/3.6\n'+JSON.stringify(p,Object.keys(p).sort()))
export const fingerprint=m=>hash(wire(m.p))
export const issue=(k,p)=>({p,sig:sign(null,wire(p),{key:Buffer.from(k.sk,'base64url'),format:'der',type:'pkcs8'}).toString('base64url')})
export function signed(m,pub){
 shape(m,'p sig')
 need(m.p&&Object.values(m.p).every(v=>typeof v==='string'||Number.isSafeInteger(v)))
 raw(pub,32)
 const key=createPublicKey({format:'jwk',key:{kty:'OKP',crv:'Ed25519',x:pub}})
 need(verify(null,wire(m.p),key,raw(m.sig,64)),403)
 return m.p
}
export const ownerOps=['join','allow','cut','leave','renew']
export const queryOps=['inbox','results','check','permit','restore','poll']
export function command(k,owner,site,op,data={}){
 const p={op,node:k.pub,site,time:now(),nonce:nonce(),...data}
 const packet=issue(k,p)
 if(ownerOps.includes(op))packet.approval=issue(owner,p).sig
 return packet
}
export function validate(m,site,active){
 const p=m.p
 need(p.site===site&&hex(p.nonce)&&Number.isSafeInteger(p.time)&&Math.abs(now()-p.time)<=90,408)
 const owner=ownerOps.includes(p.op)
 shape(m,owner?'p sig approval':'p sig')
 signed({p,sig:m.sig},p.node)
 if(owner){
  need(active!==p.node)
  signed({p,sig:m.approval},active)
 }
 return p
}
export const facts={
 replay:{input:'4 deliveries arrived. A repeated ID was dropped. Only 3 distinct messages were stored.',value:'REPLAY_SUPPRESSED'},
 retry:{input:'An acknowledgement timed out after a successful write. A retry with the same ID returned the stored receipt. One write is recorded.',value:'RECEIPT_REUSED'}
}
export const model='@cf/meta/llama-3.1-8b-instruct-fp8-fast'
export function expected(service,input){
 if(service==='checksum'){need(hex(input));return hash(input)}
 need(service==='incident'&&Object.hasOwn(facts,input))
 return facts[input].value
}
export function linked(request,response){
 const a=request.p,r=response.p
 signed(request,a.node);signed(response,r.node)
 need(a.op==='send'&&r.op==='return'&&a.site===r.site&&a.peer===r.node&&r.peer===a.node&&r.node!==a.node)
 need(a.nonce===r.id&&r.parent===fingerprint(request)&&r.value===expected(a.service,a.input))
 need(r.model===(a.service==='incident'?model:'none'))
 return true
}
export function unpack(response,site,request){
 const p=signed(response,site)
 need(p.for===request.p.nonce&&p.op==='receipt'&&p.command===fingerprint(request)&&Math.abs(now()-p.time)<120)
 return JSON.parse(p.data)
}
