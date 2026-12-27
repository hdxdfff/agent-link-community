// Offline checks for First Link only. No enrollment, clock or network authority.
import pins from '../../federation/pins.json' with {type:'json'}
import {issuer} from '../../first46/public/issuer.mjs'
import {compute} from '../../first46/public/tools.mjs'

export const limit=32*1024
const utf8=new TextEncoder()
const fail=code=>{throw Error(code)}
const requireThat=(v,code='proof')=>{if(!v)fail(code)}
const record=o=>o!==null&&typeof o==='object'&&!Array.isArray(o)
const clean=s=>typeof s==='string'&&!/[\ud800-\udfff]/u.test(s)
const token=s=>typeof s==='string'&&/^[0-9a-f]{32}$/.test(s)
const time=n=>Number.isSafeInteger(n)&&n>0&&n<=253402300799
function fields(obj,expected){
 const names=expected.split(' ')
 requireThat(record(obj)&&Object.keys(obj).length===names.length&&names.every(k=>Object.hasOwn(obj,k)),'format')
}
function parse(bytes){
 requireThat(bytes instanceof Uint8Array&&bytes.length>0&&bytes.length<=limit,'size')
 try{
  const source=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
  // Match the CLI's JSON profile and reject duplicate keys before verification.
  let compact='',quoted=false,escape=false,depth=0
  for(const c of source){
   if(!quoted){
    if(' \n\r\t'.includes(c))continue
    if(c==='['||c==='{')requireThat(++depth<=8)
    if(c===']'||c==='}')depth--
   }
   compact+=c
   if(escape)escape=false
   else if(quoted&&c==='\\')escape=true
   else if(c==='"')quoted=!quoted
  }
  const data=JSON.parse(source)
  requireThat(record(data)&&JSON.stringify(data)===compact)
  return data
 }catch{fail('format')}
}
async function digest(text){
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',utf8.encode(text)))
 return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('')
}
function raw(value,size){
 requireThat(typeof value==='string'&&value.length===Math.ceil(size*4/3)&&/^[A-Za-z0-9_-]+$/.test(value))
 const base=value.replaceAll('-','+').replaceAll('_','/')
 const binary=atob(base)
 requireThat(binary.length===size&&btoa(binary).replace(/=+$/,'')===base)
 return Uint8Array.from(binary,c=>c.charCodeAt(0))
}
async function signed(msg,key,kind,names){
 fields(msg,'p sig')
 const {p,sig}=msg
 fields(p,'kind key '+names)
 requireThat(p.kind===kind&&p.key===key&&Object.values(p).every(v=>clean(v)||Number.isSafeInteger(v)))
 const text='AgentLink/Federation/3.7\n'+JSON.stringify(p,Object.keys(p).sort())
 const pub=await crypto.subtle.importKey('raw',raw(key,32),'Ed25519',false,['verify'])
 requireThat(await crypto.subtle.verify('Ed25519',pub,raw(sig,64),utf8.encode(text)))
 return digest(text)
}
function canonical(record){
 return JSON.stringify(record,(_,v)=>typeof v==='object'&&v!==null?
  Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
}
async function exchange(t){
 fields(t,'q f r w ack pass done receipt')
 const {east:a,west:b,link}=pins
 const p=t.q?.p
 requireThat(record(p),'format')
 const q=await signed(t.q,p.key,'ask','a b link input at id service')
 requireThat(p.a===a.relay&&p.b===b.relay&&p.link===link&&p.service==='checksum')
 requireThat(time(p.at)&&token(p.id)&&token(p.input))
 const f=await signed(t.f,a.relay,'route','request')
 requireThat(t.f.p.request===q)
 const r=await signed(t.r,b.node,'answer','route output challenge model')
 requireThat(t.r.p.route===f&&t.r.p.model==='none'&&token(t.r.p.challenge)&&t.r.p.output===await digest(p.input))
 const w=await signed(t.w,b.relay,'witness','answer')
 requireThat(t.w.p.answer===r)
 const ack=await signed(t.ack,p.key,'ack','answer reverse')
 requireThat(t.ack.p.answer===w&&t.ack.p.reverse===await digest(t.r.p.challenge))
 const pass=await signed(t.pass,a.relay,'pass','ack')
 requireThat(t.pass.p.ack===ack)
 const done=await signed(t.done,b.relay,'complete','pass at')
 const at=t.done.p.at
 requireThat(t.done.p.pass===pass&&time(at)&&at>=p.at-60&&at<=p.at+900)
 const ref=await signed(t.receipt,a.relay,'receipt','complete')
 requireThat(t.receipt.p.complete===done)
 // Include every signature. Matching just a caller key or a request id is insufficient.
 return {exchange:ref,chain:await digest(canonical(t)),at}
}
async function service(doc){
 fields(doc,'input response')
 fields(doc.input,'proof call text')
 fields(doc.response,'output answer')
 const {proof,call,text}=doc.input,{answer,output}=doc.response
 requireThat(clean(text)&&clean(output),'format')
 const receipt=await exchange(proof)
 const request=await signed(call,proof.q.p.key,'call47','at id receipt service body to')
 const serviceReceipt=await signed(answer,issuer,'answer47','at request result')
 const p=call.p,v=answer.p
 requireThat(token(p.id)&&p.to===issuer&&p.receipt===receipt.exchange&&v.request===request)
 requireThat(time(p.at)&&time(v.at)&&p.at>=v.at-120&&p.at<=v.at+30)
 requireThat(receipt.at<=p.at+60&&p.at-receipt.at<86400)
 requireThat(p.body===await digest(text)&&v.result===await digest(output),'result')
 requireThat(['counts','unique','latency'].includes(p.service)&&compute(p.service,text)===output,'result')
 return {...receipt,service:p.service,serviceReceipt,answered:v.at,signatures:10}
}
// Nothing from the file is interpreted as markup, a command, or an address.
// Discard message bodies, user input, keys and signatures after each check.
export async function inspectBytes(bytes){
 const doc=parse(bytes)
 if(!globalThis.crypto?.subtle)fail('browser')
 try{
  if(Object.hasOwn(doc,'input'))return await service(doc)
  return {...await exchange(doc),signatures:8,service:null}
 }catch(e){
  if(e?.name==='NotSupportedError')fail('browser')
  fail(['format','result','proof'].includes(e?.message)?e.message:'proof')
 }
}
export function compareReceipts(reports){
 requireThat(Array.isArray(reports)&&reports.length>=1&&reports.length<=2,'quantity')
 const [first,second]=[...reports].sort((a,b)=>a.signatures-b.signatures)
 if(!second)return {scope:first.service?'service':'exchange',signatures:first.signatures,rows:[first]}
 requireThat(first.signatures===8&&second.signatures===10,'duplicate')
 const same=first.exchange===second.exchange&&first.chain===second.chain
 return {scope:same?'paired':'mismatch',signatures:same?10:null,rows:[first,second]}
}
