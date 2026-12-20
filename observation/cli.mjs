import {lstatSync,readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {create,openTrial,readJson} from '../joint/files.mjs'
import {isUtf8} from 'node:buffer'
import {must,id,hash} from '../mesh/wire.mjs'
import {assess,validate} from './protocol.mjs'
import {session} from './session.mjs'
import {checkReceipt,checkFile} from '../delivery/node.mjs'
import {matchFiles} from '../delivery/handoff.mjs'
process.umask(0o077)
const args=process.argv.slice(2),[op,dir,value]=args
const help=[
 'Agent Link · receipt 5.7 · Node.js 22.13+',
 'Offline commands',
 ' node observation/cli.mjs sample',
 ' node observation/cli.mjs match SENDER.json RECIPIENT.json FULL_SENDER_CODE',
 ' node observation/cli.mjs verify RECEIPT.json [EXPECTED_64_HEX_CODE]',
 ' node observation/cli.mjs init NEW_PRIVATE_DIR sender|observer',
 ' node observation/cli.mjs describe PUBLIC_REPORT.txt',
 ' node observation/cli.mjs plan SOURCE DESTINATION ID BYTES SHA256 START_UTC END_UTC NEW_PLAN.json',
 ' node observation/cli.mjs review DIR PLAN.json',
 ' node observation/cli.mjs compare PLAN.json [observation.json]',
 'Live commands require separate, explicit agreement',
 ' node observation/cli.mjs approve DIR AGREED_CODE',
 ' node observation/cli.mjs send DIR PUBLIC_REPORT.txt',
 ' node observation/cli.mjs receive DIR',
 ' node observation/cli.mjs status DIR',
 ' node observation/cli.mjs stop DIR'
].join('\n')
const say=value=>console.log(JSON.stringify(value,null,2))
function file(path,max){
 const s=lstatSync(path)
 must(s.isFile()&&s.size>0&&s.size<=max)
 return readFileSync(path)
}
async function main(){
 if(!op||op==='help')return console.log(help)
 if(op==='sample'){
  must(args.length===1)
  const {q:query,receipt}=typeof AGENTLINK_SAMPLE==='string'?JSON.parse(AGENTLINK_SAMPLE):readJson(fileURLToPath(new URL('./sample/read.json',import.meta.url)))
  const result=await checkReceipt({query,receipt})
  must(result.state==='read'&&result.clientRead&&result.signatures===4&&!result.executionConfirmed)
  return say({offline:true,sample:true,verified:true,scope:'historical-delivery',...result})
 }
 if(op==='match'){
  must(args.length===4)
  return say({verified:true,scope:'first-read',...await matchFiles(dir,value,args[3])})
 }
 if(op==='verify'){
  must(args.length===2||args.length===3)
  const result=await checkFile(dir)
  if(value!==undefined)must(/^[0-9a-f]{64}$/.test(value)&&result.code===value)
  return say({offline:true,sample:false,verified:true,scope:'historical-delivery',expectedCodeMatched:value!==undefined,...result})
 }
 if(op==='describe'){
  must(args.length===2)
  const b=file(dir,1024)
  must(isUtf8(b))
  return say({bytes:b.length,sha256:hash(b),suggestedID:id(),offline:true})
 }
 if(op==='plan'){
  must(args.length===9)
  const [,source,destination,id,n,sha256,a,b,out]=args
  const parse=s=>{
   const utc=Date.parse(s)
   must(Number.isSafeInteger(utc)&&new Date(utc).toISOString().replace('.000Z','Z')===s&&utc%1000===0)
   return utc/1000
  }
  must(String(Number(n))===n)
  const p=validate({source,destination,id,bytes:Number(n),sha256,start:parse(a),end:parse(b)})
  writeFileSync(out,JSON.stringify(p,null,2)+'\n',{flag:'wx',mode:0o600})
  return say({offline:true,plan:p})
 }
 if(op==='init'){
  must(args.length===3&&['sender','observer'].includes(value))
  const pins=typeof AGENTLINK_PINNED==='string'?JSON.parse(AGENTLINK_PINNED):readJson(fileURLToPath(new URL('../messenger/pins.json',import.meta.url)))
  return say({address:create(dir,value==='sender'?'summit':'link',pins),offline:true})
 }
 if(op==='compare'){
  must([2,3].includes(args.length))
  const p=validate(readJson(dir))
  const hidden=assess(p)
  if(!value)return say({hidden})
  const raw=file(value,12288).toString('utf8').trim().replaceAll('\r\n','\n'),evidence=JSON.parse(raw)
  must(raw===JSON.stringify(evidence,null,2)||raw===JSON.stringify(evidence))
  const revealed=assess(p,evidence)
  if(!revealed.verified)process.exitCode=2
  return say({hidden,revealed})
 }
 must(['review','approve','send','receive','status','stop'].includes(op)&&
  args.length===(['review','approve','send'].includes(op)?3:2))
 const box=openTrial(dir)
 try{
  const s=session(dir,box)
  const result=await s[op](op==='review'?readJson(value):op==='send'?file(value,1024):value)
  say({...result,clientRequests:s.calls()})
 }finally{box.release()}
}
main().catch(e=>{
 const code=Number.isInteger(e.status)?e.status:'unknown'
 if(op==='verify'||op==='sample'||op==='match')say({offline:true,verified:false,outcome:'unknown',action:'check-original-and-code',executionConfirmed:false})
 else if(op==='compare')say({verified:false,outcome:'unknown',action:'check-status',autoResend:false})
 else if(['plan','init','describe','review'].includes(op))console.error('Offline check failed. Verify the arguments, private folder, report bytes and agreement. No request was sent.')
 else console.error('Action did not finish ('+code+'). Keep this directory. If a send was attempted, check status and coordinate before any further action. No automatic resend.')
 process.exitCode=1
})
