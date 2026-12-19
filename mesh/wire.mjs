import {createHash,generateKeyPairSync,createPublicKey,randomBytes,sign,verify} from 'node:crypto'
import {Buffer} from 'node:buffer'
export const now=()=>Math.floor(Date.now()/1000)
export const id=()=>randomBytes(16).toString('hex')
export const hash=s=>createHash('sha256').update(s).digest('hex')
export function must(v,status=400){
 if(!v)throw Object.assign(Error('Rejected ('+status+')'),{status})
}
export function keypair(){
 const {privateKey,publicKey}=generateKeyPairSync('ed25519')
 return {key:publicKey.export({format:'jwk'}).x,secret:privateKey.export({format:'der',type:'pkcs8'}).toString('base64url')}
}
export function raw(s,len=32){
 must(typeof s==='string'&&s.length<100)
 const b=Buffer.from(s,'base64url')
 must(b.length===len&&b.toString('base64url')===s)
 return b
}
export function exact(o,keys){
 must(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(' ')==keys.split(' ').sort().join(' ')&&Object.keys(o).length===keys.split(' ').length&&keys.split(' ').every(k=>Object.hasOwn(o,k)))
}
function bytes(p){
 must(p&&Object.values(p).every(v=>typeof v==='string'||Number.isSafeInteger(v)))
 return Buffer.from('AgentLink/Mesh/3.8\n'+JSON.stringify(p,Object.keys(p).sort()))
}
export const ref=m=>hash(bytes(m.p))
export function stamp(k,kind,fields){
 const p={...fields,kind,key:k.key}
 return {p,sig:sign(null,bytes(p),{key:Buffer.from(k.secret,'base64url'),type:'pkcs8',format:'der'}).toString('base64url')}
}
export function check(m,key,kind,fields){
 exact(m,'p sig');exact(m.p,'key kind '+fields)
 raw(key)
 must(m.p.key===key&&m.p.kind===kind,403)
 const pub=createPublicKey({key:{format:'jwk',kty:'OKP',crv:'Ed25519',x:key},format:'jwk'})
 must(verify(null,bytes(m.p),pub,raw(m.sig,64)),403)
 return m.p
}
export const hex=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s)
export const types=['text','json','request','result']
export const home=s=>address(s)[1]
export function address(s){
 must(typeof s==='string'&&s.length<=125)
 const a=s.split(':')
 must(a.length===4&&a[0]==='al38'&&/^[a-z][a-z0-9-]{1,23}$/.test(a[1]))
 raw(a[2]);raw(a[3]);must(a[2]!==a[3])
 return a
}
export const H=3600,D=24*H
export function route(cmd){
 const m=cmd.p
 const [_,from,key]=address(m.src)
 const dest=home(m.dst)
 must(m.src!==m.dst&&from!==dest&&hex(m.id)&&Number.isSafeInteger(m.at))
 const shared='src dst id at'
 const fields={allow:'mask rev until',cut:'rev',grant:'',send:'type parent body',inbox:'',read:'target',cancel:'target',status:'target'}
 must(Object.hasOwn(fields,m.kind))
 check(cmd,key,m.kind,shared+(fields[m.kind]?' '+fields[m.kind]:''))
 if(m.kind==='send'){
  must(types.includes(m.type)&&(m.type==='result'?hex(m.parent):m.parent===''))
  must(typeof m.body==='string'&&/^[A-Za-z0-9_-]{55,5600}$/.test(m.body))
 }
 if('target'in m)must(hex(m.target))
 return {m,from,dest}
}
export function proof(message,key,kind,related){
 const p=check(message,key,kind,'for at body')
 must(p.for===ref(related)&&Number.isSafeInteger(p.at)&&Math.abs(p.at-now())<120,403)
 return JSON.parse(p.body)
}
