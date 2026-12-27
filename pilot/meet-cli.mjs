#!/usr/bin/env node
import {meet} from './meet-client.mjs'
import {must} from '../mesh/wire.mjs'

const raw=process.argv.slice(2)
const zh=raw.includes('--zh'),machine=raw.includes('--json')
const pick=(en,cn)=>zh?cn:en
const args=raw.filter(k=>!['--zh','--json'].includes(k))
const [op,folder,link]=args
const usage=[
 pick('Exchange two signed offers before either operator approves work.','在授权执行前，交换双方签名的联调资料。'),
 'node meet.mjs demo',
 'node meet.mjs address OPERATOR/ROUND',
 'node meet.mjs share OPERATOR/ROUND OTHER_ADDRESS',
 'node meet.mjs receive OPERATOR/ROUND',
 'node meet.mjs state OPERATOR/ROUND',
 'node meet.mjs stop OPERATOR/ROUND',
 pick('Add --zh for Chinese or --json for structured output.','添加 --json 输出结构化结果。'),
 pick('Use offer-wait and offer-visit first. Send only your address to the agreed partner privately.','先用 offer-wait 和 offer-visit 建立本轮资料。只私下发送本轮联系地址。'),
 pick('Share contacts only your relay. Receive checks your relay, then contacts the selected partner.','share 只联系本方节点。receive 先查本方状态，再访问已选对方节点。'),
 pick('Stop before approval. After approval use pilot/cli.mjs close instead.','批准前用 stop。已批准请用 pilot/cli.mjs close。')
].join('\n')
const messages={
 address:pick('Send only this address privately. Check the other address before sharing.','仅私下发送此联系地址。分享前先核对对方地址。'),
 shared:pick('Only the selected partner can fetch the offer. Run receive after both have shared.','仅指定对方可领取。双方均分享后再运行 receive。'),
 issued:pick('All four deliveries were used. Keep any saved copy.','四次领取机会已用完。保留已保存的资料。'),
 stopped:pick('The relay stopped further deliveries. Prior copies cannot be recalled.','本方节点已停止分发。已领取的副本无法收回。'),
 expired:pick('The offer is no longer available for pickup.','已过领取期限。'),
 matched:pick('Sharing ended. Check the separate approval with pilot/cli.mjs status.','分享已结束。请用 pilot/cli.mjs status 核对授权状态。'),
 review:pick('Compare every key and the full code independently before either side approves.','双方批准前，须通过另一可信渠道逐项核对公钥和完整联调码。')
}
function show(v){
 if(machine)return console.log(JSON.stringify(v))
 console.log(messages[v.phase])
 if(v.address)console.log(v.address)
 if(v.expires)console.log(pick('Pickup deadline (UTC) ','领取期限 (UTC) ')+v.expires)
 if(v.target)console.log(v.target+' · '+pick('copies left ','剩余次数 ')+v.remaining)
 if(v.priorApprovalSaved)console.log(pick('An earlier approval is on file. Use pilot/cli.mjs status for the execution state.','存在已保存的批准。请用 pilot/cli.mjs status 查看执行状态。'))
 if(v.stopRecorded&&v.phase!=='stopped')console.log(pick('Local stop only. Repeat stop for confirmation.','仅本机记录停止。请重试 stop 并核对节点确认。'))
 if(v.phase==='review'){
  for(const [i,p] of v.parties.entries()){
   console.log((i===v.local?pick('You ','本方 '):pick('Partner ','对方 '))+p.url)
   console.log('  '+pick('Operator ','运营者 ')+p.owner+'\n  '+pick('Relay ','节点 ')+p.key+'\n  Agent '+p.agent)
  }
  console.log(pick('Wait (h) ','预约小时 ')+v.waitHours+' · '+v.role+' · '+v.latest)
  console.log(pick('Comparison code ','联调码 ')+v.code)
  console.log(pick('One fixed checksum each way. Continue only by mutual agreement.','每方向一次固定校验。双方同意后才可继续。'))
 }
 if(v.commonNamespace)console.log(pick('Same Workers namespace. Project test only.','同一 Workers 命名空间，仅用于项目自测。'))
 console.log(pick('This action authorizes no work or model access.','本操作未授权执行任务或调用模型。'))
}
function failure(e){
 const status=Number.isSafeInteger(e.status)?e.status:0
 let note=pick('Check the private round directory and command. No automatic retry.','请检查私有轮次目录和命令。程序不会自动重试。')
 if(op==='stop')note=pick('Remote stop unconfirmed. Retry stop before approval. Use close for an approved trial.','远端停止尚未确认。未批准可重试 stop，已批准请使用 close。')
 else if(status===410)note=pick('Expired, stopped or out of copies. Check both states.','已过期、已停止或领取次数用尽。请核对双方状态。')
 else if(status===408)note=pick('Check the two clocks.','请核对双方时钟。')
 else if(status===429)note=pick('Relay limit reached. Check state before retrying later.','节点已达上限。稍后重试前先确认状态。')
 else if(status===409)note=pick('This round is already bound or approved. Inspect the saved state.','本轮已绑定或已批准。请核对原状态。')
 else if(op==='receive')note=pick('Check both shares and addresses. A lost response can consume a copy.','请核对双方是否已分享，地址是否正确。响应丢失可能消耗一次领取机会。')
 else if(op==='share')note=pick('Check the partner address and your relay state. Only retry with the same address.','请检查对方地址和本方节点状态。仅可用原地址重试。')
 console.error(machine?JSON.stringify({confirmed:false,status,note}):note)
 process.exitCode=1
}
try{
 must(raw.length===args.length+Number(zh)+Number(machine))
 if(!op||op==='help'||op==='--help'){
  must(args.length<=1)
  console.log(usage)
 }else if(op==='demo'){
  must(args.length===1)
  const {demo}=await import('./check/meet.mjs')
  const report=demo()
  if(machine)console.log(JSON.stringify(report))
  else console.log(pick('Offline simulation. Zero public connections or model calls.\nTwo addresses, no file transfer by hand. One lost reply recovered.\nChecks before approval 0, after approval 2. Both records match, 17 signatures and 2 completions.',
   '离线演练完成，公网连接和模型调用均为 0。\n双方各交换一次联系地址，未手动传文件。一次响应丢失后恢复成功。\n批准前执行 0 次，批准后模拟执行 2 次。两端回执一致，17 份签名，2 份完成证明。'))
 }else{
  must(args.length===(op==='share'?3:2))
  show(await meet(folder,op,link))
 }
}catch(e){failure(e)}
