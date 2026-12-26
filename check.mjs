// This entry point has no network access unless --live is selected by the caller.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {randomUUID,createPublicKey,verify} from 'node:crypto'
import {must,hash,exact,now,raw} from './mesh/wire.mjs'
import {audit,pairing} from './joint/evidence.mjs'
import {inspect,model} from './resident/protocol.mjs'
const PIN='-utx0ol3ApDmz1QCVzwvqcHar5pyFxpdjA0PHa1pB0c'
const base='https://agent-link-connect.agentlink-lab.workers.dev'
const read=name=>JSON.parse(readFileSync(new URL(name,import.meta.url)))
export function beacon(receipt,id,text,live){
 exact(receipt,'p key signature')
 const {p,key,signature}=receipt
 exact(p,'op id digest time')
 must(key===PIN&&p.op==='checksum'&&p.id===id&&p.digest===hash(text))
 must(Number.isSafeInteger(p.time)&&p.time>0&&(!live||Math.abs(p.time-now())<=120))
 const pub=createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:PIN},format:'jwk'})
 const bytes=Buffer.from('agent-link-connect/2.2\n'+JSON.stringify(p,Object.keys(p).sort()))
 must(verify(null,bytes,pub,raw(signature,64)))
}
async function get(request,path,opts={}){
 const r=await request(base+path,{...opts,redirect:'error',signal:AbortSignal.timeout(13000)})
 must(r.ok,r.status)
 const text=await r.text()
 must(text.length<16000)
 return JSON.parse(text)
}
export async function runCheck(args,request=fetch,write=console.log){
 const zh=args.includes('--zh')
 const log=(en,cn)=>write(zh?cn:en)
 let step='input'
 try{
 must(args.every(x=>['--live','--zh'].includes(x))&&args.length===new Set(args).size)
 step='joint/sample.json'
 const sample=read(step)
 const pair=pairing(read('messenger/pins.json'),...sample.publicTrialAddresses)
 const r=audit(pair,sample.proof)
 must(r.transcript==='d4bab8c141845d473d1b0e604bc73b37897c91e87987d50ba4524a26e0ecf4d2')
 log('1/3  Verified both checksum directions and both client confirmations (14 signatures).','1/3  两个方向的摘要与双方确认均已核验，共 14 个签名。')
 step='resident/samples'
 const ai=read('./resident/samples/model.json'),digest=read('./resident/samples/digest.json')
 const a=inspect(ai,pair.pins,'c25ad7adadfd4c13446ae37e9be7604f0bdf2b8c4181650d2c60bbd62300a57b')
 const b=inspect(digest,pair.pins,'79f18cc2cc8026b48125fadd7e8a8c953088c87bd8e427012ca44363a88833e8')
 must(a.engine===model&&b.engine==='sha256'&&ai.answer.p.output==='41.')
 log('2/3  Verified the archived model answer and reverse digest (12 signatures).','2/3  已核验云端模型历史回答与反向摘要，共 12 个签名。')
 step='beacon/sample.json'
 beacon(read(step),'db9fd679-0571-4f48-b728-405074a2ea01','Agent Link · Beacon 你好 🍃',false)
 log('3/3  Verified the archived Beacon reply (1 signature).','3/3  已核验 Beacon 的 A2A 历史回执，共 1 个签名。')
 if(args.includes('--live')){
  step='Beacon card'
  const card=await get(request,'/.well-known/agent-card.json')
  must(card.supportedInterfaces.some(x=>x.url===base+'/a2a'&&x.protocolVersion==='1.0'&&x.protocolBinding==='JSONRPC'))
  must(card.capabilities.extensions.some(x=>x.uri===base+'/.well-known/beacon-receipt-v1.json'&&x.required===false&&x.params?.pin===PIN))
  step='A2A SendMessage'
  const id=randomUUID(),messageId=randomUUID(),text='agent-link-public-trial-'+randomUUID()
  const body={jsonrpc:'2.0',id,method:'SendMessage',params:{message:{messageId,role:'ROLE_USER',parts:[{text}]}}}
  const reply=await get(request,'/a2a',{method:'POST',headers:{'content-type':'application/json','a2a-version':'1.0'},body:JSON.stringify(body)})
  must(reply.id===id&&reply.jsonrpc==='2.0'&&!Object.hasOwn(reply,'error')&&!Object.hasOwn(reply.result,'task'))
  const msg=reply.result.message
  must(msg.role==='ROLE_AGENT'&&msg.parts.length===1&&typeof msg.parts[0].text==='string')
  const receipt=JSON.parse(msg.parts[0].text)
  beacon(receipt,messageId,text,true)
  log('LIVE  One random public checksum received and verified. No inference.','公网  已验证一条新生成的随机文本摘要，未调用模型。')
  write(JSON.stringify({marker:text,inputId:messageId,rpcId:id,receipt}))
 }else log('Offline only. No data sent. Use --live to send one random test string to Beacon.',
   '本次只做离线核验。添加 --live 可向 Beacon 发送一条随机测试字符串。')
 log('These relays have one operator. For a two-person check, open joint/README.md.',
   '示例节点由同一方运营。双人联调步骤见 joint/README.md。')
 }catch(e){throw Object.assign(Error('Check failed'),{stage:step,status:e.status})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)try{await runCheck(process.argv.slice(2))}catch(e){
 const step=e.stage,zh=process.argv.includes('--zh')
 console.error(zh?'未通过，停在':'Check failed at',step,e.status||'')
 if(step==='input')console.error('node check.mjs [--zh] [--live]')
 process.exitCode=1
}
