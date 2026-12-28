import {createInterface} from 'node:readline'
import {Writable} from 'node:stream'
import {must} from '../mesh/wire.mjs'
import {reviewCommand} from './review-session.mjs'

export async function input(count,zh){
 const tty=process.stdin.isTTY===true
 const prompt=second=>process.stderr.write(zh?
  (second?'输入对方发来的单行签名，输入隐藏。\n':'输入原先核对的 64 位联调码，输入隐藏。\n'):
  (second?'Paste the other operator’s line (hidden).\n':'Paste the original comparison code (hidden).\n'))
 if(!tty){
  let n=0,data=''
  for await(const chunk of process.stdin){
   n+=chunk.length
   must(n<=180,413)
   data+=chunk.toString('latin1')
  }
  const rows=data.replace(/\r?\n$/,'').split(/\r?\n/)
  must(rows.length===count)
  return rows
 }
 const out=new Writable({write(_b,_e,cb){cb()}})
 const rl=createInterface({input:process.stdin,terminal:true,output:out,historySize:0,crlfDelay:Infinity})
 const rows=[]
 rl.on('SIGINT',()=>rl.close())
 try{
  prompt(false)
  for await(const line of rl){
   must(line.length<=105)
   rows.push(line)
   if(rows.length===count)break
   prompt(true)
  }
  must(rows.length===count)
  return rows
 }finally{rl.close();out.end();process.stdin.pause()}
}

const usage=zh=>zh?
 `在已完成的双节点预约联调目录运行。无网络操作。
  node review.mjs demo --zh
  node review.mjs status 目录 --zh
  node review.mjs start 目录 --reviewed --zh   A 方签署
  node review.mjs show 目录 --zh                只显示本人签名，私下交换
  node review.mjs inspect 目录 --zh             核对对方签名
  node review.mjs reply 目录 --reviewed --zh    B 方签署
  node review.mjs finish 目录 --zh              A 方保存配对结果
--reviewed 表示本人已复核本次完整记录并同意签署私下确认。
原始联调码和收到的签名从标准输入读取，勿放在命令行或公开帖子。`:
 `Optional offline check after a completed two-relay appointment.
  node review.mjs demo
  node review.mjs status DIR
  node review.mjs start DIR --reviewed   side A signs
  node review.mjs show DIR               display only your line for private exchange
  node review.mjs inspect DIR            check the received line
  node review.mjs reply DIR --reviewed   side B signs
  node review.mjs finish DIR             side A saves the pair
Use --reviewed only after checking the completed receipt and agreeing to sign privately.
Supply the original code and any incoming line via stdin. Keep them off the command line.`

function describe(r,zh){
 if(r.line)return r.line
 if(r.mode==='offline')return zh?
  '离线演练通过。17 份联调签名，双方各签一份确认。核对期间零网络请求，未新增服务执行。':
  'Offline rehearsal passed. 17 trial signatures and two operator confirmations. No network requests or new service work during review.'
 const stage={closed:'已关闭，尚未签署',started:'已签首份确认', 'both-signed':'两份确认已核对'}[r.phase]
 return zh?[
  r.side+' 方 · '+r.own+' ↔ '+r.other+' · '+stage,
  '原回执 '+r.receiptSignatures+' 份签名 · 本地保存 '+r.operatorSignatures+' 份确认',
  r.incomingMatches?'来信与本轮一致。本次检查没有保存或签署。':'',
  (r.windowClosed?'签署与出示窗口已关闭。':'截止时间 '+r.replyBy),
  r.sameNamespace?'两个节点共用部署域。':'',
  '独立运营权和真人阅读未核实。本步骤不授权工作或公开发布。'
 ].filter(Boolean).join('\n'):[
  'Side '+r.side+' · '+r.own+' ↔ '+r.other+' · '+r.phase,
  r.receiptSignatures+' receipt signatures · '+r.operatorSignatures+' confirmations saved locally',
  r.incomingMatches?'Incoming line matches. Nothing signed or saved by this check.':'',
  r.windowClosed?'Signing and display window closed.':'Deadline '+r.replyBy,
  r.sameNamespace?'Both nodes share a deployment namespace.':'',
  'Independent operation and human review unverified. No work or publication rights.'
 ].filter(Boolean).join('\n')
}

export async function main(argv){
 const zh=argv.includes('--zh')
 try{
  const flags=argv.filter(x=>x.startsWith('--'))
  must(new Set(flags).size===flags.length&&flags.every(f=>['--zh','--help','--json','--reviewed'].includes(f)))
  const json=flags.includes('--json'),reviewed=flags.includes('--reviewed')
  const args=argv.filter(x=>!flags.includes(x))
  const [action,folder]=args
  if(flags.includes('--help')||!argv.length){
   must(!reviewed)
   console.log(usage(zh))
   return
  }
  if(action==='demo'){
   must(args.length===1&&!reviewed)
   const {demo}=await import('./check/review-demo.mjs')
   const result=await demo()
   console.log(json?JSON.stringify(result):describe(result,zh))
   return
  }
  must(args.length===2&&['status','start','show','inspect','reply','finish'].includes(action))
  must(reviewed===['start','reply'].includes(action),403)
  const [code,incoming]=await input(['inspect','reply','finish'].includes(action)?2:1,zh)
  const r=await reviewCommand(action,folder,code,{incoming,reviewed})
  console.log(json?JSON.stringify(r):describe(r,zh))
 }catch(e){
  const late=e.status===410
  console.error(zh?(late?'时间窗口不匹配。请核对时钟或使用 status 验证历史。':
   '未确认。请核对目录、原联调码、双方角色和完整签名。签署须明确使用 --reviewed。'):
   (late?'Window mismatch. Check the clock or use status for history.':
   'Not confirmed. Check the folder, original code, role and signature. Signing requires --reviewed.'))
  process.exitCode=1
 }
}
