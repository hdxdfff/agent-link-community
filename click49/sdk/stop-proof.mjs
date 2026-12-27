// Standalone cancellation receipt reader. No profile or service descriptor.
import {createHash,createPublicKey,verify} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {lstatSync,readFileSync} from 'node:fs'

const origin='https://agent-link-open.agentlink-lab.workers.dev'
const domain='AgentLink/Federation/3.7\n'
const digest=b=>createHash('sha256').update(b).digest('hex')
function requireValue(v){
 if(!v)throw Error('Invalid signed cancellation receipt')
}
function exact(o,keys){
 requireValue(o&&typeof o==='object'&&!Array.isArray(o)&&
  Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k)))
}
function bytes(s,n){
 requireValue(typeof s==='string'&&s.length<=128)
 const b=Buffer.from(s,'base64url')
 requireValue(b.length===n&&b.toString('base64url')===s)
 return b
}
function checked(v,kind,fields){
 exact(v,['p','sig'])
 const {p}=v
 exact(p,['at','aud','key','kind','nonce',...fields])
 for(const field of fields)requireValue(typeof p[field]==='string'&&/^[a-f0-9]{64}$/.test(p[field]))
 requireValue(p.kind===kind+'48'&&p.aud===origin&&Number.isSafeInteger(p.at)&&p.at>0)
 requireValue(typeof p.nonce==='string'&&/^[a-f0-9]{32}$/.test(p.nonce))
 bytes(p.key,32)
 const key=createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:p.key},format:'jwk'})
 const body=Buffer.from(domain+JSON.stringify(p,Object.keys(p).sort()))
 requireValue(verify(null,body,key,bytes(v.sig,64)))
 return digest(body)
}
export function verifyStop(receipt,expectedPin,now=Math.floor(Date.now()/1000)){
 exact(receipt,['format','intent','claim','noticed'])
 const {format,intent,claim,noticed}=receipt
 requireValue(format==='AgentLink/Stop/1')
 const stop=checked(intent,'stop',['service','job'])
 const taken=checked(claim,'claim',['job'])
 checked(noticed,'noticed',['job','claim','stop'])
 const {job,service,key:caller}=intent.p,provider=claim.p.key,n=noticed.p
 requireValue(provider!==caller&&n.key===provider)
 requireValue(claim.p.job===job&&n.job===job&&n.claim===taken&&n.stop===stop)
 const times=[claim.p.at,intent.p.at,n.at]
 requireValue(Number.isSafeInteger(now)&&Math.max(...times)<=now+30&&
  Math.max(...times)-Math.min(...times)<=86460&&n.at>=Math.max(...times)-30)
 const pin=digest(JSON.stringify([format,caller,provider,service,job]))
 if(expectedPin!==undefined)requireValue(expectedPin===pin)
 return {signatures:3,providerObserved:true,pin,pinMatched:expectedPin!==undefined,
  executionStopped:null,costStopped:null,workAuthorized:false}
}
export function readStop(path,expectedPin){
 const m=lstatSync(path)
 requireValue(m.isFile()&&m.nlink===1&&m.size>1&&m.size<=8192)
 const data=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(readFileSync(path))
 const doc=JSON.parse(data)
 // Only the unmodified compact export or ordinary two-space formatting.
 const original=data.replaceAll('\r\n','\n').trim()
 requireValue(original===JSON.stringify(doc)||original===JSON.stringify(doc,null,2))
 return verifyStop(doc,expectedPin)
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const args=process.argv.slice(2)
  requireValue(args.length===1||args.length===2)
  console.log(JSON.stringify(readStop(...args)))
 }catch{
  console.error('No verdict. Use node stop-proof.mjs FILE [ORIGINAL_PIN] with the original local export.')
  process.exitCode=1
 }
}
