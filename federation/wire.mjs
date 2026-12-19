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
 return Buffer.from('AgentLink/Federation/3.7\n'+JSON.stringify(p,Object.keys(p).sort()))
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
export const cases={
 retry:['An acknowledgement timed out after a successful write. A retry with the same ID returned the stored receipt. One write is recorded.','RECEIPT_REUSED'],
 replay:['4 deliveries arrived. A repeated ID was dropped. Only 3 distinct messages were stored.','REPLAY_SUPPRESSED']
}
export const model='@cf/meta/llama-3.1-8b-instruct-fp8-fast'
export function request(client,a,b,link,input=id()){
 return stamp(client,'ask',{a,b,link,input,at:now(),id:id(),service:hex(input)?'checksum':'incident'})
}
export function ask(q,a,b,link){
 const p=check(q,q.p.key,'ask','a b link input at id service')
 raw(a);raw(b)
 must(a!==b&&p.a===a&&p.b===b&&p.link===link&&hex(link)&&hex(p.id)&&Number.isSafeInteger(p.at))
 must(p.service==='checksum'?hex(p.input):p.service==='incident'&&Object.hasOwn(cases,p.input))
 return p
}
export function forwarded(t,a,b,link){
 const p=ask(t.q,a,b,link)
 must(check(t.f,a,'route','request').request===ref(t.q))
 return p
}
export function answered(t,a,b,agent,link){
 const p=forwarded(t,a,b,link)
 const r=check(t.r,agent,'answer','route output challenge model')
 must(r.route===ref(t.f)&&hex(r.challenge))
 const ai=p.service==='incident'
 must(r.model===(ai?model:'none')&&r.output===(ai?cases[p.input][1]:hash(p.input)),422)
 must(check(t.w,b,'witness','answer').answer===ref(t.r))
 return p
}
export function acknowledged(t,a,b,agent,link){
 const p=answered(t,a,b,agent,link)
 const ack=check(t.ack,p.key,'ack','answer reverse')
 must(ack.answer===ref(t.w)&&ack.reverse===hash(t.r.p.challenge))
 must(check(t.pass,a,'pass','ack').ack===ref(t.ack))
 return p
}
export function closed(t,a,b,agent,link){
 const p=acknowledged(t,a,b,agent,link)
 const done=check(t.done,b,'complete','pass at')
 must(done.pass===ref(t.pass)&&Number.isSafeInteger(done.at)&&done.at>=p.at-60&&done.at<=p.at+900)
 return p
}
export function verifyProof(t,a,b,agent,link){
 exact(t,'q f r w ack pass done receipt')
 const p=closed(t,a,b,agent,link)
 must(check(t.receipt,a,'receipt','complete').complete===ref(t.done))
 return p
}
export const ack=(k,t)=>stamp(k,'ack',{answer:ref(t.w),reverse:hash(t.r.p.challenge)})
