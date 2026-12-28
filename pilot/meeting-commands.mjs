// Public meeting CLI. Delegate to the same locked approval and transport
// logic as pilot/cli.mjs. No child process and no comparison code in argv.
import {must} from '../mesh/wire.mjs'
import {privateCode} from './private-input.mjs'
import {reviewCommand} from './review-session.mjs'
import {trialAction} from './trial-action.mjs'

export const operations=['reserve','share-slot','slot-status','fetch-slot','inspect','visit','status','resume','collect','close','verify']
const consent=['reserve','share-slot','visit','resume']
const prompt=[...consent,'fetch-slot','inspect','verify']

// Include only fields with a defined public meaning. A relay acknowledgement
// of one leg is not proof that the other relay closed the appointment.
function present(op,v){
 const data={operation:op,modelCalls:0,independentOperatorConfirmed:false}
 for(const field of ['phase','paired','sent','received','until','reservedUntil','pickupEnabled',
    'pickupsRemaining','bothClosuresVerified','nodeClosureVerified','offerSharing','signatureVerified',
    'liveStatusChecked','workAuthorized','granted','secondsRemaining','receiptFrom']){
  if(Object.hasOwn(v,field))data[field]=v[field]
 }
 if(op==='inspect')data.phase='inspected'
 if(v.bothClosuresVerified===true)Object.assign(data,{signatures:17,closures:2})
 return data
}
export async function appointmentCommand(args,zh=false){
 const [op,folder,flag]=args
 must(operations.includes(op)&&folder&&!folder.startsWith('-'))
 must(consent.includes(op)?args.length===3&&flag==='--agreed':args.length===2)
 const code=prompt.includes(op)?await privateCode(zh):undefined
 if(op==='verify'){
  const saved=await reviewCommand('status',folder,code)
  must(saved.receiptSignatures===17&&saved.networkRequests===0,403)
  return {operation:op,phase:'verified',bothClosuresVerified:true,signatures:saved.receiptSignatures,
   closures:2,operatorSignatures:saved.operatorSignatures,sameNamespace:saved.sameNamespace,modelCalls:0,
   networkRequests:0,workAuthorized:false,independentOperatorConfirmed:false}
 }
 const request=[op,folder]
 if(['reserve','share-slot','fetch-slot','visit'].includes(op))request.push(code)
 // The locked controller always loads this one file from the checked round.
 if(op==='inspect'||op==='visit')request.push('received-slot.json')
 if(op==='visit')request.push('120')
 let exitStatus=0,view
 await trialAction(request,value=>{view=present(op,value)},{
  expected:code,paired:true,exit:n=>{exitStatus=n},notice:()=>{}
 })
 must(view,409)
 if(exitStatus)Object.assign(view,{exitStatus})
 return view
}

export function appointmentDescription(v,zh){
 const t=(en,cn)=>zh?cn:en
 const lines=[]
 const add=(en,cn)=>lines.push(t(en,cn))
 if(v.phase==='verified')add('Offline verification complete.','已离线核对本轮原件。')
 if(v.bothClosuresVerified){
  add('17 signatures and both completions verified.','17 份签名和两端完成记录均已核实。')
  if(v.operation!=='verify')add('Use verify with the original code to check your saved copy offline.','用 verify 和单独保存的联调码离线检查已存回执。')
  else add('Private confirmations on file · '+v.operatorSignatures,'已保存的私下复核签名 · '+v.operatorSignatures+' 份')
 }else if(v.phase==='reserved'){
  add('Host reservation verified. Visitor approval is still required.','等待方预约已核实，仍需来访方另行批准。')
  if(v.pickupsRemaining===undefined)add('Only share-slot enables pickup. Use slot-status to check an earlier attempt.','仅 share-slot 开启领取。若已尝试，请用 slot-status 核实。')
  else add('Pickups remaining · '+v.pickupsRemaining,'剩余领取次数 · '+v.pickupsRemaining)
 }else if(v.phase==='received'){
  add('Reservation saved. Inspect it before deciding. No checks started.','预约已保存。请先用 inspect 核对，尚未启动校验。')
 }else if(v.phase==='inspected'){
  lines.push(v.receiptFrom)
  add('Signed reservation checked offline. Availability has not been checked.','已离线核验签名预约。当前是否仍可用，须向节点确认。')
  add('A separate visit permits one fixed checksum each way for up to 120 seconds.','另行批准 visit 后，双方各校验一次固定摘要，最长 120 秒。')
 }else if(v.phase==='complete'){
  add('One completion verified. Use collect for the other completion only.','仅核实一端完成。用 collect 取回另一端已有证明。')
 }else if(v.phase==='closed'||v.phase==='expired'){
  add(v.phase==='expired'?'Expired.':'Closed.',v.phase==='expired'?'本轮已过期。':'本轮已关闭。')
  add('No joint completion verified.','未确认双方完成。')
 }else{
  add('Active. Check status before resuming the original approval or closing.','本轮仍在进行。请先查 status，再决定是否沿用原授权恢复或关闭。')
 }
 if(v.offerSharing==='unconfirmed')add('Offer withdrawal pending. Repeat close to check it.','资料停止分发尚未确认，请在原目录再次执行 close。')
 if(v.reservedUntil||v.until)lines.push(t('Deadline · ','截止时间 · ')+(v.reservedUntil??new Date(v.until*1000).toISOString()))
 if(v.sameNamespace)add('Both relays are in the same deployment namespace.','两个节点位于同一部署命名空间。')
 add('No model calls. Operator independence remains unverified.','模型调用为零，运营者独立性仍须另行核实。')
 return lines.join('\n')
}
