// Canonical format for this one-checksum profile. Flat ASCII records only.
import {createHash,randomBytes,generateKeyPairSync,createPublicKey,sign,verify} from 'node:crypto'
import {Buffer} from 'node:buffer'
export const now=()=>Math.floor(Date.now()/1000)
export const id=()=>randomBytes(16).toString('hex')
export const sha=x=>createHash('sha256').update(x).digest('hex')
export const ok=x=>{if(!x)throw Error('rejected')}
export function keypair(){
 const k=generateKeyPairSync('ed25519')
 return {pub:k.publicKey.export({format:'jwk'}).x,sk:k.privateKey.export({type:'pkcs8',format:'der'})}
}
const wire=p=>Buffer.from('AgentLink/one/1\n'+JSON.stringify(p,Object.keys(p).sort()))
export const ref=m=>sha(wire(m.p))
export const seal=(k,p)=>({p,sig:sign(null,wire(p),{key:Buffer.from(k.sk),format:'der',type:'pkcs8'}).toString('base64url')})
const fields={grant:'until',cert:'prev until',ask:'prev text',answer:'prev value',ack:'prev'}
function raw(s,n){
 ok(typeof s==='string'&&s.length<=90)
 const b=Buffer.from(s,'base64url')
 ok(b.length===n&&b.toString('base64url')===s)
 return b
}
export function read(m,op,from,to,sid){
 const p=m.p
 ok(Object.keys(m).sort().join()==='p,sig'&&Object.keys(p).sort().join()===('op from to sid time '+fields[op]).split(' ').sort().join())
 ok(p.op===op&&p.from===from&&p.to===to&&from!==to&&p.sid===sid&&/^[0-9a-f]{32}$/.test(sid))
 ok(Object.values(p).every(x=>typeof x==='string'&&/^[A-Za-z0-9_-]+$/.test(x)||Number.isSafeInteger(x)))
 ok(typeof sid==='string'&&Number.isSafeInteger(p.time))
 raw(from,32);raw(to,32)
 const k=createPublicKey({format:'jwk',key:{kty:'OKP',crv:'Ed25519',x:from}})
 ok(verify(null,wire(p),k,raw(m.sig,64)))
 return p
}
export function offered(t,root,peer){
 const sid=t.grant.p.sid,relay=t.cert.p.to
 const g=read(t.grant,'grant',peer,root,sid)
 const c=read(t.cert,'cert',root,relay,sid)
 const a=read(t.ask,'ask',relay,peer,sid)
 ok(relay!==peer&&g.until===g.time+600&&c.until===g.until&&c.prev===ref(t.grant)&&a.prev===ref(t.cert))
 ok(typeof a.text==='string'&&/^[a-f0-9]{32}$/.test(a.text))
 ok(c.time>=g.time&&a.time>=c.time&&a.time<g.until)
 return {sid,relay,g,a}
}
export function answered(t,root,peer){
 const x=offered(t,root,peer)
 const b=read(t.answer,'answer',peer,x.relay,x.sid)
 ok(b.time>=x.a.time&&b.time<x.g.until&&b.prev===ref(t.ask)&&b.value===sha(x.a.text))
 return {...x,b}
}
export function verifyAll(t,root,peer){
 const x=answered(t,root,peer)
 const ack=read(t.ack,'ack',x.relay,peer,x.sid)
 ok(ack.prev===ref(t.answer)&&ack.time>=x.b.time&&ack.time<x.g.until&&ack.time<=now()+15)
 return {sid:x.sid,peer,relay:x.relay,signatures:5,checksums:1}
}
