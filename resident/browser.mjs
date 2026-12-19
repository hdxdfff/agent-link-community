// Pure verification for the browser. Shares schema & binding checks with the Node SDK.
import {validators} from './verify.mjs'
export async function browserProof(bundle,pins,ticket,nacl=globalThis.nacl){
 const must=x=>{if(!x)throw Error('Invalid cloud receipt')}
 const raw=(value,n)=>{
  must(typeof value==='string'&&value.length<100)
  const s=atob(value.replaceAll('-','+').replaceAll('_','/'))
  must(s.length===n&&value===btoa(s).replaceAll('+','-').replaceAll('/','_').replaceAll('=',''))
  return Uint8Array.from(s,c=>c.charCodeAt(0))
 }
 const address=s=>{
  must(typeof s==='string'&&s.length<=125)
  const a=s.split(':')
  must(a.length===4&&a[0]==='al38'&&/^[a-z][a-z0-9-]{1,23}$/.test(a[1]))
  raw(a[2],32);raw(a[3],32);must(a[2]!==a[3])
  return a
 }
 const exact=(x,keys)=>{
  const list=keys.split(' ')
  must(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===list.length&&list.every(k=>Object.hasOwn(x,k)))
 }
 const utf=s=>new TextEncoder().encode(s)
 const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')
 const packet=p=>{
  must(p&&Object.values(p).every(v=>typeof v==='string'||Number.isSafeInteger(v)))
  return utf('AgentLink/Mesh/3.8\n'+JSON.stringify(p,Object.keys(p).sort()))
 }
 const check=(q,key,kind,keys)=>{
  exact(q,'p sig');exact(q.p,'key kind '+keys)
  must(q.p.kind===kind&&q.p.key===key&&nacl.sign.detached.verify(packet(q.p),raw(q.sig,64),raw(key,32)))
  return q.p
 }
 exact(bundle,'lease job ready gate answer ack')
 const hashes=new Map()
 await Promise.all(Object.values(bundle).map(async q=>hashes.set(q,await digest(packet(q.p)))))
 const prompt=bundle.job.p.prompt,output=bundle.answer.p.output
 const [promptHash,replyHash]=await Promise.all([digest(utf(prompt)),digest(utf(output))])
 const validators41=validators({address,home:s=>address(s)[1],check,ref:q=>hashes.get(q),exact,
  hash:value=>{must(value===prompt||value===output);return value===prompt?promptHash:replyHash},must,hex:s=>typeof s==='string'&&/^[0-9a-f]{32}$/.test(s)})
 return validators41.inspect(bundle,pins,ticket)
}
