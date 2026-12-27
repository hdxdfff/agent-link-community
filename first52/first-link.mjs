// One ephemeral, opt-in round with the project relays. No persistent credentials.
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,unlinkSync,writeFileSync} from 'node:fs'
import {isDeepStrictEqual} from 'node:util'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import pins from '../federation/pins.json' with {type:'json'}
import {answered,exact,hash,keypair,must,now,ref,request,stamp,verifyProof} from '../federation/wire.mjs'
import {issuer} from '../first46/public/issuer.mjs'
import {endpoint,inspect,order} from '../ten47/protocol.mjs'
import {directoryURL,validLogin,reviewClaim,observation,issueLookup,issueNumber} from './listing.mjs'
import {receiptURL} from '../first46/directory-receipt.mjs'
import {optionalListing,summarize} from './listing-receipt.mjs'
import {roles,prepare} from '../first46/directory.mjs'

const sample='delivered\nretry\ndelivered\nread'
const result='[["delivered",2],["retry",1],["read",1]]'
const chain=()=>[pins.east.relay,pins.west.relay,pins.west.node,pins.link]
export const checksum=hash
function checkDraft(draft){
 if(draft===undefined)return
 exact(draft,'login role')
 must(validLogin(draft.login)&&roles.includes(draft.role))
}
async function post(url,value,permit,signal){
 if(permit)permit()
 const timeout=AbortSignal.timeout(40000)
 const r=await fetch(url,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(value),signal:signal?AbortSignal.any([signal,timeout]):timeout})
 if(r.status!==200)throw Object.assign(Error('Service rejected request'),{status:r.status})
 return responseJSON(r,16384)
}
async function responseJSON(r,max){
 const chunks=[]
 let size=0
 for await(const data of r.body){
  size+=data.byteLength
  must(size<=max)
  chunks.push(data)
 }
 return parseJSON(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(chunks)))
}
// Offline browser exports. A service receipt embeds the same eight envelopes.
// An optional companion must represent that exact exchange, not only the key.
export function verifyService(data){
 exact(data,'input response')
 const {input,response}=data
 must(typeof input?.text==='string'&&input.text.isWellFormed()&&typeof response?.output==='string'&&response.output.isWellFormed())
 const {service}=inspect(input,response,issuer)
 return {verified:true,scope:'service',signatures:10,exchange:ref(input.proof.receipt),
  service,resultVerified:true,serviceReceipt:ref(response.answer),authorization:'none'}
}
export function verifyReceipt(proof,companion){
 const q=verifyProof(proof,...chain())
 must(q.service==='checksum')
 const exchange=ref(proof.receipt)
 if(companion===undefined)return {verified:true,scope:'exchange',signatures:8,exchange,
   service:null,resultVerified:false,serviceReceipt:null,authorization:'none'}
 const result=verifyService(companion)
 must(result.exchange===exchange&&isDeepStrictEqual(proof,companion.input.proof))
 return {...result,scope:'paired'}
}

export function verifyTrial(data){
 exact(data,'input response')
 const {input,response}=data
 const report=inspect(input,response,issuer)
 must(report.service==='counts'&&input.text===sample&&report.output===result)
 return {verified:true,signatures:10,service:report.service,counts:JSON.parse(report.output),receipt:ref(response.answer)}
}
// Only a verified random challenge is passed to the local callback. Neither a
// remote endpoint nor a message can select a file, tool or command to execute.
export async function runTrial({answer=checksum,draft,permit,signal}={}){
 must(typeof answer==='function')
 checkDraft(draft)
 const k=keypair()
 const q=request(k,pins.east.relay,pins.west.relay,pins.link)
 const base=pins.east.url+'/v1/'
 const gate=permit?()=>permit(ref(q)):undefined
 const t=await post(base+'open',{q},gate,signal)
 exact(t,'q f r w')
 const req=answered(t,...chain())
 must(req.key===k.key&&req.id===q.p.id&&t.q.sig===q.sig&&req.service==='checksum'&&Math.abs(now()-req.at)<=120)
 const challenge=t.r.p.challenge
 const reverse=await answer(challenge)
 must(reverse===hash(challenge)&&Math.abs(now()-req.at)<=120)
 const ack=stamp(k,'ack',{answer:ref(t.w),reverse})
 const proof=await post(base+'confirm',{q,ack},gate,signal)
 const done=verifyProof(proof,...chain())
 must(done.id===req.id&&proof.q.sig===q.sig&&proof.ack.sig===ack.sig)
 const input=order(k,proof,'counts',sample,issuer)
 const data={input,response:await post(endpoint,input,gate,signal)}
 const summary=verifyTrial(data)
 return {data,summary,...(draft?{draft:prepare(k,proof,draft.login,draft.role)}:{})}
}
// Verify both artifacts before the optional read-only directory request.
export function reviewDraft(data,draft,login){
 verifyTrial(data)
 return reviewClaim(data.input.proof,draft,login)
}
export async function directoryStatus(data,draft,login){
 const local=reviewDraft(data,draft,login)
 const r=await fetch(directoryURL,{method:'GET',redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)})
 if(r.status!==200)throw Object.assign(Error('Directory unavailable'),{status:r.status})
 return {local,directory:observation(local,await responseJSON(r,131072))}
}
// New signed receipts are portable point-in-time observations. The old status
// command remains a live HTTPS projection, not a saved admission credential.
export function checkDirectory(packet,draft,login){
 return summarize(packet,optionalListing(draft,login),false)
}
export async function captureDirectory(draft,login){
 const selected=optionalListing(draft,login)
 const r=await fetch(receiptURL,{method:'GET',redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)})
 if(r.status!==200)throw Object.assign(Error('Directory unavailable'),{status:r.status})
 must(r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json')
 const packet=await responseJSON(r,32768)
 return {packet,summary:summarize(packet,selected,true)}
}

export async function issueStatus(data,draft,login,number){
 must(issueNumber(number))
 return issueLookup(reviewDraft(data,draft,login),draft,number,responseJSON)
}
export function parseJSON(text){
 // Reject hidden duplicate members rather than signing off on the last one.
 const data=JSON.parse(text)
 let compact='',quoted=false,escaped=false
 for(const c of text){
  if(quoted||!' \t\n\r'.includes(c))compact+=c
  if(escaped)escaped=false
  else if(quoted&&c==='\\')escaped=true
  else if(c==='"')quoted=!quoted
 }
 must(compact===JSON.stringify(data))
 return data
}
function read(path,limit=16384){
 const before=lstatSync(path)
 must(before.isFile()&&before.size>0&&before.size<=limit)
 const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0))
 try{
  const info=fstatSync(fd)
  must(info.isFile()&&info.dev===before.dev&&info.ino===before.ino&&info.size===before.size)
  const raw=Buffer.alloc(limit+1)
  let size=0
  while(size<raw.length){
   const count=readSync(fd,raw,size,raw.length-size,null)
   if(!count)break
   size+=count
  }
  must(size===info.size)
  return parseJSON(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw.subarray(0,size)))
 }finally{closeSync(fd)}
}
async function cli(args){
 const [op,path,flag,login,role,out]=args
 if(['directory','check-directory'].includes(op)){
  must((args.length===2||args.length===4)&&path)
  const draft=flag===undefined?undefined:read(flag,6499)
  if(op==='check-directory')return checkDirectory(read(path,32768),draft,login)
  // Reject an existing output before any public read. No in-place update.
  const fd=openSync(path,'wx',0o600)
  let saved=false
  try{
   const {packet,summary}=await captureDirectory(draft,login)
   writeFileSync(fd,JSON.stringify(packet)+'\n')
   saved=true
   return summary
  }finally{
   const meta=fstatSync(fd)
   closeSync(fd)
   if(!saved){
    try{
     const s=lstatSync(path)
     if(s.dev===meta.dev&&s.ino===meta.ino)unlinkSync(path)
    }catch{}
   }
  }
 }
 if(op==='receipt'&&(args.length===2||args.length===3))return verifyReceipt(read(path),args.length===3?read(flag,32768):undefined)
 if(op==='service'&&args.length===2)return verifyService(read(path,32768))
 if(op==='verify'&&args.length===2)return verifyTrial(read(path))
 if(op==='issue'&&args.length===5)return issueStatus(read(path),read(flag,6499),login,role)
 if(['review','status'].includes(op)&&args.length===4){
  const fn=op==='review'?reviewDraft:directoryStatus
  return fn(read(path),read(flag,6499),login)
 }
 if(op!=='try'||!path||!(args.length===2||args.length===6&&flag==='--draft'&&out)){
  console.log('Usage: node first-link.mjs try PROOF.json [--draft GITHUB_LOGIN ROLE DRAFT.json]\n       node first-link.mjs verify PROOF.json\n       node first-link.mjs receipt EXCHANGE.json [SERVICE.json]\n       node first-link.mjs service SERVICE.json\n       node first-link.mjs review PROOF.json DRAFT.json GITHUB_LOGIN\n       node first-link.mjs status PROOF.json DRAFT.json GITHUB_LOGIN\n       node first-link.mjs directory NEW.json [DRAFT.json GITHUB_LOGIN]\n       node first-link.mjs check-directory CAPTURE.json [DRAFT.json GITHUB_LOGIN]\n       node first-link.mjs issue PROOF.json DRAFT.json GITHUB_LOGIN ISSUE_NUMBER')
  process.exitCode=2
  return
 }
 const draft=out?{login,role}:undefined
 checkDraft(draft)
 const files=[]
 try{
  for(const file of draft?[path,out]:[path]){
   const fd=openSync(file,'wx',0o600)
   files.push({file,fd,ok:false})
  }
  const v=await runTrial({draft})
  for(const [i,file] of files.entries()){
   writeFileSync(file.fd,JSON.stringify(i?v.draft:v.data,null,2)+'\n')
   file.ok=true
  }
  return {...v.summary,localDraft:Boolean(draft),registered:false,...(draft?{local:reviewDraft(v.data,v.draft,login)}:{})}
 }finally{
  for(const file of files){
   const st=fstatSync(file.fd)
   closeSync(file.fd)
   if(!file.ok){
    // Do not remove a file substituted after the exclusive creation.
    try{
     const s=lstatSync(file.file)
     if(s.dev===st.dev&&s.ino===st.ino)unlinkSync(file.file)
    }catch{}
   }
  }
 }
}
if(typeof AGENT_LINK_MCP_BUILD==='undefined'&&process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const v=await cli(process.argv.slice(2))
  if(v)console.log(JSON.stringify(v))
 }catch(e){
  let reason='Check the proof, clock, network and file paths. No automatic retry.'
  if(['receipt','service'].includes(process.argv[2]))reason='Check the local receipt files and their pairing. No network request was made.'
  else if(process.argv[2]==='verify')reason='Expected the fixed ten-signature trial. Use receipt for a browser exchange or service for an exported service result.'
  else if(e.code==='EEXIST')reason='Choose a new output file.'
  else if(process.argv[2]==='check-directory')reason='Check the signed directory receipt and optional matching draft. Offline only.'
  else if(process.argv[2]==='directory')reason='Check the optional signed draft, clock and directory availability. No record submitted.'
  else if(process.argv[2]==='issue')reason='Check the signed files, exact login, numeric issue ID and GitHub availability. No submission or retry.'
  else if(['review','status'].includes(process.argv[2]))reason='Check the matching proof, draft, exact GitHub login and system time. Status requires the public directory. No submission made.'
  else if(e.status)reason='HTTP or protocol status '+e.status
  console.error('Stopped.',reason)
  process.exitCode=1
 }
}
