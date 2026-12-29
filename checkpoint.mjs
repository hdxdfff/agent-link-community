#!/usr/bin/env node
// Drop-in companion for Operator Check 1.8.0. A snapshot never resumes a trial.
import {createHash} from 'node:crypto'
import {lstatSync,readFileSync,realpathSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {isDeepStrictEqual as equal} from 'node:util'
import {fileURLToPath,pathToFileURL} from 'node:url'

const root=dirname(fileURLToPath(import.meta.url))
const modules=[
 'joint/evidence.mjs','mesh/vendor/nacl-fast.cjs','mesh/wire.mjs','pilot/client.mjs',
 'pilot/meet.mjs','pilot/operator-review.mjs','pilot/pickup.mjs','pilot/private-input.mjs',
 'pilot/protocol.mjs','pilot/read.mjs','resident/protocol.mjs','resident/verify.mjs'
]
const pin='49b0d9e46cee2a0cfe82c68f2af1c139e571fa72acd72d3a2d4299682795465d'
const sha=b=>createHash('sha256').update(b).digest('hex')
const required=value=>{if(!value)throw Error('inconsistent')}
const actual=s=>process.platform==='win32'?s.toLowerCase():s
const canonical=p=>required(actual(realpathSync.native(p))===actual(p))
function verifyProgram(){
 const hashes=modules.map(name=>{
  const path=join(root,name)
  canonical(path)
  const stat=lstatSync(path)
  required(stat.isFile()&&stat.nlink===1&&stat.size>0&&stat.size<=131072)
  const raw=readFileSync(path)
  required(raw.length===stat.size)
  return [name,sha(raw)]
 })
 required(sha(JSON.stringify(hashes))===pin)
}

function privateLocation(path,folder=false){
 canonical(path)
 const m=lstatSync(path)
 required(folder?m.isDirectory():m.isFile()&&m.nlink===1&&m.size>=2&&m.size<=32768)
 if(process.platform!=='win32')required(!(m.mode&0o077)&&m.uid===process.getuid())
}

// Read only public trial artifacts by default. The status command reads only
// the operator key, after checking the exact saved origins and comparison code.
async function snapshot(dir,expected){
 const {read}=await import('./pilot/read.mjs')
 const {check,exact,now}=await import('./mesh/wire.mjs')
 const {agreement,appointment,checkPermit,checkSlot,verifyBundle}=await import('./pilot/protocol.mjs')
 const {ownLink}=await import('./pilot/meet.mjs')
 const {reviewedRound,reviewFormat,inspectStart,verifyReview}=await import('./pilot/operator-review.mjs')
 const profile=dirname(dir)
 privateLocation(dir,true)
 privateLocation(profile,true)
 const get=(name,parent=false,optional=false)=>{
  const path=join(parent?profile:dir,name)
  if(optional&&!lstatSync(path,{throwIfNoEntry:false}))return null
  privateLocation(path)
  const doc=read(path,true)
  required(doc&&typeof doc==='object'&&!Array.isArray(doc))
  return doc
 }
 const maybe=name=>get(name,false,true)
 const mine=get('offer.json'),peer=get('peer.json')
 const deal=agreement([mine,peer])
 required(deal.protocol===appointment&&deal.code===expected)
 const side=deal.entries.findIndex(o=>equal(o,mine))
 required(side===0||side===1)
 const other=1-side,host=side===deal.host,local=deal.nodes[side]
 const settings=get('node.json',true),relay=get('relay.json',true)
 exact(settings,'name script owner limit')
 exact(relay,'url key owner')
 required(local.name===settings.name&&local.owner===settings.owner&&local.owner===relay.owner&&
  local.url===relay.url&&local.key===relay.key&&new URL(local.url).hostname.split('.')[0]===settings.script)
 required(ownLink(mine).n.url===local.url&&ownLink(peer).n.url===deal.nodes[other].url)
 const link=maybe('meeting.json'),stopped=maybe('meeting-stop.json'),closing=maybe('closing.json')
 if(link)required(equal(link,{from:ownLink(mine).line,to:ownLink(peer).line}))
 if(stopped)required(link&&equal(link,stopped))
 if(closing)required(equal(closing,{code:expected}))
 const permit=maybe('approval.json')
 const vote=permit?checkPermit(deal,side,permit):null
 const slot=maybe('slot.json'),copy=maybe('received-slot.json')
 required(host?!copy:!slot)
 const invitation=slot||copy
 let reservation
 if(invitation){
  exact(invitation,'slot reservation')
  required(invitation.slot&&invitation.reservation)
  reservation=checkSlot(deal,invitation.slot,invitation.reservation)
  if(host)required(equal(invitation.reservation,permit))
  else if(permit)required(equal(copy.slot,permit.slot))
 }
 const record=maybe('record.json'),receipt=maybe('receipt.json'),end=maybe('closure.json')
 const single=maybe('review-start.json'),both=maybe('review-pair.json')
 if(end)exact(end,'closed')
 if(end)required(end.closed)
 const closed=end?.closed??record?.closed
 if(closed){
  const c=check(closed,local.key,'trial.closed','at code side until state summary')
  required(c.code===expected&&c.side===side&&['complete','expired','closed'].includes(c.state))
  required(Number.isSafeInteger(c.at)&&c.at>0&&Number.isSafeInteger(c.until)&&c.until>0)
  if(c.state==='expired')required(c.at>=c.until)
  if(c.state==='complete')required(record)
  else required(c.summary===''&&!record&&!receipt)
 }
 if(record){
  exact(record,'bundle closed')
  const result=verifyBundle(record.bundle,expected)
  const c=record.closed.p
  required(permit&&equal(record.bundle.votes[side],permit)&&equal(record.closed,closed))
  required(c.state==='complete'&&c.summary===result.summary&&c.until===result.until&&
   c.at>=result.from&&c.at<c.until&&record.bundle.legs.every(l=>c.at>=l.ack.p.at-10))
  if(invitation)required(equal(invitation.slot,record.bundle.votes[1-deal.host].slot))
 }
 if(receipt){
  const r=reviewedRound(receipt,expected)
  required(record&&equal(receipt.bundle,record.bundle)&&equal(receipt.closures[side],record.closed))
  if(single){
   exact(single,'format first')
   required(host&&single.format===reviewFormat)
   inspectStart(r,single.first)
  }
  if(both){
   verifyReview(receipt,expected,both)
   if(host)required(single&&single.first===both.first)
  }
 }else required(!single&&!both)
 const till=vote?.until??reservation?.until
 const history={
  role:host?'host':'visitor',sameNamespace:deal.commonNamespace,comparisonMatched:true,
  savedApproval:!!vote,signedReservation:!!reservation,localStopRequested:!!(closing||stopped),
  localClosure:closed?.p.state??null,closureFile:!!end,savedCompletions:receipt?2:record?1:0,
  transcriptSignatures:receipt?17:record?16:0,reviewSignatures:both?2:single?1:0,
  localDeadline:till?new Date(till*1000).toISOString():null
 }
 // Never reuse a cached assessment after a network wait or a concurrent close.
 const identity=sha(JSON.stringify([settings,relay,mine,peer,link,stopped,closing,permit,slot,copy,record,receipt,end,single,both]))
 return {deal,side,local,permit,invitation,history,record,receipt,closed,identity,till,
  pendingStop:!!closing,key:join(profile,'operator.key'),notBefore:vote?.at??reservation?.at??local.at,
  clock:now}
}

async function status(s,transport){
 const {signedControl,checkView}=await import('./pilot/client.mjs')
 const {check,exact,proof,now}=await import('./mesh/wire.mjs')
 const {read}=await import('./pilot/read.mjs')
 required(s.permit||s.pendingStop||s.closed)
 required(process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0')
 privateLocation(s.key)
 const owner=read(s.key,true)
 exact(owner,'key secret')
 required(owner.key===s.local.owner)
 const q=signedControl(s.deal,s.side,owner,'status')
 const ask=check(q,s.local.owner,'trial.admin','at id op code side body')
 required(ask.op==='status'&&ask.body==='{}'&&ask.code===s.deal.code&&ask.side===s.side)
 const response=await transport(s.local.url+'/v1/pilot/admin',{method:'POST',redirect:'error',credentials:'omit',
  cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(q),signal:AbortSignal.timeout(15000)})
 const type=response.headers.get('content-type')?.split(';')[0].trim()
 if(response.status!==200||type!=='application/json'||response.redirected||!response.body||
    Number(response.headers.get('content-length')??0)>26000){
  await response.body?.cancel()
  throw Error('unconfirmed')
 }
 const parts=[]
 let bytes=0
 for await(const chunk of response.body){
  bytes+=chunk.byteLength
  required(bytes<=26000)
  parts.push(chunk)
 }
 const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(parts))
 const signed=JSON.parse(text)
 required(JSON.stringify(signed)===text)
 const body=proof(signed,s.local.key,'proof',q)
 required(JSON.stringify(body)===signed.p.body&&Math.abs(signed.p.at-now())<=45&&Math.abs(ask.at-now())<=45)
 const v=checkView(body,s.deal,s.side)
 if(s.closed)required(equal(v.closed,s.closed))
 if(s.record)required(equal(v.bundle,s.record.bundle))
 if(s.receipt)required(equal(v.remote,s.receipt.closures[1-s.side]))
 if(v.bundle){
  required(s.permit&&equal(v.bundle.votes[s.side],s.permit))
  if(s.invitation)required(equal(v.bundle.votes[1-s.deal.host].slot,s.invitation.slot))
 }
 if(v.phase==='active'){
  required(s.permit&&v.until<=s.permit.owner.p.until&&v.until>now()&&s.notBefore<=now()+45)
  if(v.invitation){
   required(equal(v.invitation.reservation,s.permit))
   if(s.invitation)required(equal(v.invitation,s.invitation))
  }
  required(v.paired||(!v.sent&&!v.received))
 }
 return {phase:v.phase,asOf:new Date(signed.p.at*1000).toISOString(),
  deadline:new Date(v.until*1000).toISOString(),
  completions:v.phase==='complete'?(v.remote?2:1):0,
  paired:v.paired??null,outboundAckConfirmed:v.sent??null,inboundAckRecorded:v.received??null}
}

function describe(s,live){
 const h=s.history
 const now=s.clock()
 const byLocalTime=!s.till?'unknown':now<s.notBefore?'not-yet':now>=s.till?'elapsed':'within'
 let state,next
 if(h.savedCompletions===2||live?.completions===2){
  state='both-complete'
  next=h.savedCompletions===2&&h.closureFile?'keep-receipt':'save-with-status'
 }else if(h.localClosure==='closed'||live?.phase==='closed'){
  state='closed';next='do-not-restart'
 }else if(h.localClosure==='expired'||live?.phase==='expired'){
  state='expired';next='do-not-restart'
 }else if(h.localStopRequested){
  state='stop-pending';next=s.pendingStop?'confirm-close':'confirm-stop'
 }else if(h.savedCompletions===1||live?.completions===1){
  state='one-complete';next='compare-closures'
 }else if(byLocalTime==='elapsed'||byLocalTime==='not-yet'){
  state='outside-local-window';next='do-not-restart'
 }else if(live?.phase==='active'&&live.paired&&live.inboundAckRecorded&&!live.outboundAckConfirmed){
  state='outbound-unconfirmed';next='compare-closures'
 }else if(live?.phase==='active'){
  state=live.paired?'paired':h.role==='host'?'reserved':'unpaired'
  next='confirm-both'
 }else if(h.savedApproval){
  state='approval-saved';next='check-own-relay'
 }else if(h.signedReservation){
  state='invitation-only';next='ask-host'
 }else{
  state='offers-only';next='review-only'
 }
 return {state,next,history:h,byLocalTime,relay:live,networkRequests:live?1:0,
  verifiedCurrentPeerPermission:false,independentOperatorConfirmed:false,newWork:0,
  modelCalls:0,grants:0,changesToRound:0,automaticRetry:false}
}

export async function checkpoint(folder,expected,{online=false,transport=fetch}={}){
 let step='program'
 try{
  verifyProgram()
  step='local'
  required(typeof online==='boolean'&&typeof folder==='string'&&folder.length&&
   !folder.startsWith('-')&&!/[\u0000-\u001f\u007f]/.test(folder)&&
   typeof expected==='string'&&/^[a-f0-9]{64}$/.test(expected))
  const dir=resolve(folder)
  const s=await snapshot(dir,expected)
  let live=null
  if(online){
   step='relay'
   live=await status(s,transport)
  }
  step='recheck'
  const final=await snapshot(dir,expected)
  required(s.identity===final.identity&&s.side===final.side)
  return describe(final,live)
 }catch{
  throw Object.assign(Error('Round check not confirmed'),{step})
 }
}

export function explain(v,zh=false){
 const t=(en,cn)=>zh?cn:en
 const h=v.history
 const meaning={
  'keep-receipt':t('Both signed completions are saved. Keep the original receipt.','双方完成证明均已保存。请保留原回执。'),
  'save-with-status':t('Both completions verified. Run meet.mjs status to save the missing local evidence.','已确认双方完成。用 meet.mjs status 补存本地缺少的证据。'),
  'do-not-restart':v.state==='closed'?t('Your relay signed a closure. Do not restart.','本方节点已签署关闭记录。请勿重启本轮。'):
   v.state==='expired'?t('The relay confirmed expiry. Do not restart.','节点已确认到期。请勿重启本轮。'):
   t('Outside the local time window. Current peer status is unknown. Do not resume.','本机时钟已超出授权时段。对方当前状态未知，请勿恢复。'),
  'confirm-close':t('A local close is pending. Confirm close on the original relay. Do not resume.','已记录关闭请求，尚缺关闭确认。请在原节点确认关闭，勿恢复。'),
  'confirm-stop':t('A local stop is on file. Check offer sharing with meet.mjs state. Do not resume.','本机已记录停止。用 meet.mjs state 核实分享状态，勿恢复。'),
  'compare-closures':v.state==='outbound-unconfirmed'?
   t('The incoming acknowledgement is recorded. The outgoing acknowledgement is unconfirmed. Check closures before any retry.',
     '已记录对方的确认。本方发出的确认是否送达仍未知。请先核对两端关闭证明，勿重发任务。'):
   t('Only one completion verified. Compare closures privately. Do not repeat the checks.','仅确认一端完成。请私下核对关闭证明，勿重复执行校验。'),
  'check-own-relay':t('Approval saved. Admission and completion are unknown. Check only your relay.','已保存本方批准。尚未确认节点接收或完成，请只查询本方节点。'),
  'ask-host':t('Signed invitation only. Ask the host whether the slot is still available.','只确认了预约签名。请向等待方核实是否仍可使用。'),
  'review-only':t('Signed offers only. No approval found here. Compare the original identities privately.','只确认了双方提议，未找到本方批准。请私下核对原身份。'),
  'confirm-both':v.state==='reserved'?t('Host reserved. No visitor approval confirmed here.','等待方已预约。此处尚未确认来访方批准。'):
   v.state==='paired'?t('Relay confirmed pairing. The exchange has not completed. Reconfirm consent before any action.','本方节点已确认配对，尚未完成。继续前请双方重核意愿。'):
   t('Your relay has an unpaired visit. Do not start a second visit.','本方节点有尚未配对的访问。请勿另开一轮。')
 }
 const lines=[meaning[v.next],
  t('Saved completions · ','已保存完成记录 · ')+h.savedCompletions+'/2'+t(' · Private confirmations · ','  私下复核签名 · ')+h.reviewSignatures+'/2',
  v.relay?t('Own signed status at ','本方节点签署状态时间 ')+v.relay.asOf:t('Offline. Current node status unknown.','离线核对，尚未查询节点当前状态。')]
 if(v.relay?.phase==='active')lines.push(t('Relay deadline UTC ','节点当前截止时间 UTC ')+v.relay.deadline)
 else if(h.localDeadline)lines.push(t('Saved deadline UTC ','本地原截止时间 UTC ')+h.localDeadline)
 if(h.sameNamespace)lines.push(t('Both relays share a namespace.','两个节点使用同一命名空间。'))
 lines.push(t('No work, approval or retry. Current consent by the other operator is unconfirmed.',
  '未执行任务、批准或重试。对方当前是否同意仍需独立确认。'))
 return lines.join('\n')
}

const usage=[
 'node checkpoint.mjs offline OPERATOR/ROUND [--zh] [--json]',
 'node checkpoint.mjs status OPERATOR/ROUND --own [--zh] [--json]'
].join('\n')
async function main(raw){
 const zh=raw.includes('--zh'),json=raw.includes('--json')
 const args=raw.filter(x=>x!=='--zh'&&x!=='--json')
 const [mode,dir,flag]=args
 if(!raw.length||raw.length===1&&mode==='--help')return console.log(usage)
 const online=mode==='status'
 if(raw.length!==args.length+Number(zh)+Number(json)||!dir||dir.startsWith('-')||
    !(online?args.length===3&&flag==='--own':args.length===2&&mode==='offline')){
  console.error(json?JSON.stringify({confirmed:false,step:'usage'}):usage)
  process.exitCode=2
  return
 }
 let at='program'
 try{
  verifyProgram()
  const {privateCode}=await import('./pilot/private-input.mjs')
  at='input'
  const result=await checkpoint(dir,await privateCode(zh),{online})
  console.log(json?JSON.stringify(result):explain(result,zh))
 }catch(e){
  const step=['local','relay','recheck','program'].includes(e.step)?e.step:at
  const help={
   program:zh?'请核对 1.8.0 发行包，并将本程序放在 meet.mjs 旁。':'Check the 1.8.0 ZIP and put this file next to meet.mjs.',
   input:zh?'请在隐藏提示中输入双方原先核对的完整联调码。':'Enter the previously agreed full comparison code at the hidden prompt.',
   local:zh?'请核对原联调码、双方提议、本方身份和该轮原始资料。':'Check the original comparison code, both offers, local identity and saved files.',
   relay:zh?'本方节点状态未确认。保留原件，先做 offline 核对。':'Own relay status unconfirmed. Keep the original files and check offline.',
   recheck:zh?'本轮记录已变化，结果未确认。请在操作结束后重新核对。':'The saved round changed. Check again after other operations finish.'
  }
  console.error(json?JSON.stringify({confirmed:false,step,automaticRetry:false}):help[step])
  process.exitCode=1
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main(process.argv.slice(2))
