// Agent Link 3.4. Both peers opt into one synthetic checksum each. No tool or model execution.
import {createHash,generateKeyPairSync,createPublicKey,sign,verify,randomBytes} from 'node:crypto'
import {Buffer} from 'node:buffer'
export const now=()=>Math.floor(Date.now()/1000)
export const hash=s=>createHash('sha256').update(s).digest('hex')
export const random=()=>randomBytes(16).toString('hex')
export const scope='al34/checksum-pair'
export const must=(ok,status=400)=>{if(!ok)throw Object.assign(new Error('rejected'),{status})}
export function generate(){
 const k=generateKeyPairSync('ed25519')
 return {pub:k.publicKey.export({format:'jwk'}).x,sk:k.privateKey.export({format:'der',type:'pkcs8'})}
}
export const wire=p=>Buffer.from('AgentLink/3.4\n'+JSON.stringify(p,Object.keys(p).sort()))
export function stamp(k,p){
 return {p,key:k.pub,signature:sign(null,wire(p),{key:Buffer.from(k.sk),format:'der',type:'pkcs8'}).toString('base64url')}
}
export const digest=m=>hash(wire(m.p))
export const isId=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v)
function raw(s,n){
 must(typeof s==='string' && s.length<110)
 const b=Buffer.from(s,'base64url')
 must(b.length===n&&b.toString('base64url')===s)
 return b
}
function exact(v,fields){
 must(v && typeof v==='object' && !Array.isArray(v)&&Object.keys(v).sort().join(',')===fields.split(' ').sort().join(','))
}
export function check(m,from,to,op,extra='',clock=now()){
 exact(m,'key p signature')
 const p=m.p
 exact(p,'op scope id from to time '+extra)
 must(Object.values(p).every(v=>typeof v==='string'||Number.isSafeInteger(v)))
 must(m.key===from&&from!==to&&p.from===from&&p.to===to&&p.op===op&&p.scope===scope&&isId(p.id))
 must(Number.isSafeInteger(p.time)&&p.time<=clock+30&&p.time>=clock-300,408)
 raw(from,32);raw(to,32)
 const pub=createPublicKey({format:'jwk',key:{kty:'OKP',crv:'Ed25519',x:from}})
 must(verify(null,wire(p),pub,raw(m.signature,64)),403)
 return p
}
const base=(k,to,id,op)=>({op,scope,id,from:k.pub,to,time:now()})
export function start(k,pin){
 return stamp(k,{...base(k,pin,random(),'ask'),text:random()})
}
export function accept(k,ask){
 const p=check(ask,ask.key,k.pub,'ask','text')
 must(isId(p.text))
 return stamp(k,{...base(k,p.from,p.id,'reverse'),prev:digest(ask),value:hash(p.text),text:random()})
}
export function answer(k,pin,ask,reverse){
 const p=check(ask,k.pub,pin,'ask','text')
 const r=check(reverse,pin,k.pub,'reverse','prev value text')
 must(p.id===r.id&&isId(p.text)&&isId(r.text)&&r.prev===digest(ask)&&r.value===hash(p.text))
 return stamp(k,{...base(k,pin,p.id,'result'),prev:digest(reverse),value:hash(r.text)})
}
export function finish(k,reverse,result){
 const r=check(reverse,k.pub,result.key,'reverse','prev value text')
 const p=check(result,r.to,k.pub,'result','prev value')
 must(p.id===r.id&&p.prev===digest(reverse)&&p.value===hash(r.text))
 return stamp(k,{...base(k,p.from,p.id,'ack'),prev:digest(result)})
}
export function confirmed(k,pin,result,ack){
 const a=check(ack,pin,k.pub,'ack','prev')
 must(a.id===result.p.id&&a.prev===digest(result))
}


// Standalone operator adapter. Reads/writes only a dedicated identity and a public transcript.
import {readFileSync,writeFileSync,statSync,mkdirSync,existsSync,lstatSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
const HOST='https://agent-link-pair34.agentlink-lab.workers.dev', PIN='aZt7pOWJO2zvf6gPh4pl3rUiF2AlLhTnknjOe0PVXOE'
export function verifyTranscript(t,peer,pin=PIN){
 const {ask,reverse,result,ack}=t
 const clock=ack.p.time
 const a=check(ask,peer,pin,'ask','text',clock)
 const r=check(reverse,pin,peer,'reverse','prev value text',clock)
 const b=check(result,peer,pin,'result','prev value',clock)
 const c=check(ack,pin,peer,'ack','prev',clock)
 must([r,b,c].every(p=>p.id===a.id)&&isId(a.text)&&isId(r.text))
 must(r.prev===digest(ask)&&r.value===hash(a.text)&&b.prev===digest(reverse)&&b.value===hash(r.text)&&c.prev===digest(result))
 must(c.time>=r.time&&b.time>=a.time&&c.time<=now()+30)
 return {exchange:a.id,peer,relay:pin,verified:4}
}
export function localIdentity(dir){
 mkdirSync(dir,{recursive:true,mode:0o700})
 must(lstatSync(dir).isDirectory()&&(process.platform==='win32'||!(statSync(dir).mode&0o077)))
 const f=join(dir,'node.pk8')
 if(!existsSync(f))writeFileSync(f,generate().sk,{mode:0o600,flag:'wx'})
 must(lstatSync(f).isFile()&&(process.platform==='win32'||!(statSync(f).mode&0o077)))
 const sk=readFileSync(f)
 const pub=createPublicKey({key:sk,format:'der',type:'pkcs8'}).export({format:'jwk'}).x
 return {sk,pub}
}
export async function exchange(k,send){
 const ask=start(k,PIN)
 const reverse=await send('/v1/open',ask)
 const result=answer(k,PIN,ask,reverse)
 const ack=await send('/v1/finish',result)
 confirmed(k,PIN,result,ack)
 const t={ask,reverse,result,ack}
 verifyTranscript(t,k.pub)
 return t
}
async function post(path,body){
 const response=await fetch(HOST+path,{method:'POST',headers:{'Content-Type':'application/json','User-Agent':'AgentLink-Pair/3.4'},redirect:'error',body:JSON.stringify(body),signal:AbortSignal.timeout(20000)})
 if(!response.ok)throw new Error('HTTP '+response.status)
 return response.json()
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [cmd,file,peer]=process.argv.slice(2)
 if(cmd==='verify'&&file&&peer){
  console.log(JSON.stringify(verifyTranscript(JSON.parse(readFileSync(file)),peer)))
 }else if(cmd==='run'&&file&&!existsSync(file)){
  const k=localIdentity(join(homedir(),'.agent-link-pair34'))
  const t=await exchange(k,post)
  writeFileSync(file,JSON.stringify(t,null,2),{flag:'wx',mode:0o600})
  console.log(JSON.stringify(verifyTranscript(t,k.pub)))
 }else console.error('Node 22+ | run NEW_PUBLIC_FILE.json | verify FILE.json EXPECTED_PEER_PUBLIC_KEY')
}

