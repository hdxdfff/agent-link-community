#!/usr/bin/env node
import {basename,join} from 'node:path'
import {read} from '../read.mjs'
import {digest} from '../protocol.mjs'
import {privateCode} from '../private-input.mjs'
import {project} from './project.mjs'
import {readInfo} from './remote.mjs'
import {schedule} from './policy.mjs'

const args=process.argv.slice(2)
const zh=args.includes('--zh'),json=args.includes('--json')
const label=(en,cn)=>zh?cn:en
const rest=args.filter(x=>!['--zh','--json'].includes(x))
const [op,path,supplied]=rest
const executable=basename(process.argv[1])==='visit.mjs'?'node visit.mjs':'node pilot/hosted/cli.mjs'
const template='me/first'
const hint=(action,tail='')=>executable+' '+action+' '+template+tail+(zh?' --zh':'')
function help(){
 console.log(label('Agent Link  ·  Visit the public test relay','Agent Link  ·  访问公网试用节点'))
 console.log(label('Offline rehearsal, with no account or internet connection','离线演练，无需账号和网络'))
 console.log('  '+executable+' demo'+(zh?' --zh':''))
 console.log(label('Optional live exchange. Use a new private folder such as me/first.',
  '公网试用按需开启。选择一个新的私有目录，例如 me/first。'))
 console.log('  '+hint('book'))
 console.log('  '+hint('approve',' --private'))
 console.log('  '+hint('verify',' --private'))
 console.log(label('Paste the booking code at the hidden prompt. Verify reads the receipt offline.',
  '提示后粘贴单独保存的完整联调码，输入隐藏。verify 只离线读取回执。'))
 console.log(label('Only fixed synthetic values, random identifiers, public keys, signatures and times are exchanged. No model or public signup.',
  '只交换固定校验数据、随机标识、公钥、签名和时间。模型调用为零，不会公开登记。'))
 console.log(label('Use info for the signed service status. Commands for an existing folder',
  'info 查看带签名的服务状态。已有目录可用下列命令'))
 for(const cmd of ['status','resume','collect','stop'])console.log('  '+hint(cmd))
 console.log(label('Add --json for scripts. Run book again on an incomplete booking. Keep private files private.',
  '可加 --json 供程序读取。预约中断可以原路径再用 book。请勿分享身份目录。'))
}
const phase=x=>label(x,{open:'开放',paused:'已暂停',reserved:'已预约',active:'进行中',closed:'已关闭',
 complete:'已完成',expired:'已过期',unstarted:'尚未开始','approval-saved':'已保存批准'}[x]||x)
function show(r){
 if(json){console.log(JSON.stringify(r));return}
 const say=(en,cn)=>console.log(label(en,cn))
 if(op==='info'){
  say('Project relay  ·  '+phase(r.phase),'项目试用节点  ·  '+phase(r.phase))
  console.log(r.origin)
  say('Both release pins verified. No booking made.','服务方和节点的公钥都与发行包相符。未预约。')
  return
 }
 if(r.phase==='reserved'){
  say('Reservation verified. No checks started.','预约已核验。尚未开始校验。')
  console.log(r.host)
  say('UTC deadline  '+r.expires,'预约截止时间  '+r.expires+'（UTC）')
  say('Up to '+r.maximumSeconds+' seconds for one fixed checksum each way. No model calls or public listing.',
      '每个方向各一道固定摘要校验，最长 '+r.maximumSeconds+' 秒。模型调用和公开登记均为零。')
  say('Save this full code separately before approving.','批准前请将下方完整联调码单独保存。')
  console.log(r.code)
  say('To agree, run approve with --private and paste the code at the prompt. To decline, use stop.',
      '同意后用 approve 加 --private，看到提示再输入联调码。放弃请用 stop。')
  if(path===template){
   console.log('  '+hint('approve',' --private'))
   console.log('  '+hint('stop'))
  }
  return
 }
 if(r.bothClosuresVerified){
  say('Both sides completed  ·  17 signatures  ·  2 signed completions',
      '双方完成  ·  17 个签名  ·  2 份完成声明')
  console.log('receipt.json  ·  '+r.summary)
  say('One public host, one local visitor. No model ran. Independent ownership is unconfirmed.',
      '一个公网等待方，一台本机访客。模型调用为零，运营者独立性未确认。')
  if(op!=='verify'&&path===template)console.log('  '+hint('verify',' --private'))
  return
 }
 say('This device  '+phase(r.phase),'本机  '+phase(r.phase))
 if(r.hostPhase)say('Project relay  '+phase(r.hostPhase),'项目节点  '+phase(r.hostPhase))
 if(r.hostStopVerified)say('Signed host stop verified.','已核对等待方的签名停止声明。')
 if(r.localStopSaved)say('Further local work disabled.','本机已停止后续执行。')
 if(r.phase==='complete'&&!r.localStopSaved&&r.hostPhase!=='expired'&&r.hostPhase!=='closed'){
  say('Proof incomplete. Use collect only to exchange existing completions.',
      '尚未确认双方完成。可用 collect 仅交换已有证明。')
 }else say('No joint completion verified.','尚未确认双方完成。')
}
async function main(){
 if(rest.length!==args.length-Number(zh)-Number(json))throw Error()
 if((!op||op==='--help'||op==='help')&&rest.length<=1&&!json)return help()
 if(op==='demo'&&rest.length===1){
  process.argv.splice(2,args.length,...args.filter(v=>v!==op))
  await import('../check/visit.mjs')
  return
 }
 if(op==='info'&&rest.length===1){
  const x=await readInfo(project)
  return show({...schedule,phase:x.open?'open':'paused',pinVerified:true,at:x.at,workAuthorized:false})
 }
 if(!['book','approve','status','stop','resume','collect','verify'].includes(op)||
    rest.length!==(['approve','verify'].includes(op)?3:2)||!path||path.startsWith('-')||
    (rest.length===3&&supplied!=='--private'&&!digest(supplied)))throw Error()
 const code=supplied==='--private'?await privateCode(zh):supplied
 if(op==='verify'){
  // No profile, lock, network, clock or untrusted routing on the offline path.
  const {verifyVisit}=await import('./session.mjs')
  return show(verifyVisit(read(join(path,'receipt.json'),false,true),code,project))
 }
 const {session,book}=await import('./session.mjs')
 const result=op==='book'?await book(path,project):await session(path,project,op,code)
 show(result)
 if(['approve','resume','collect'].includes(op)&&!result.bothClosuresVerified)process.exitCode=2
}
try{await main()}catch(e){
 const reason=({
  400:label('Check the command and private folder.','请核对命令和私有目录。'),
  403:label('Check the original code, release and identities.','请核对原码、发行包和身份。'),
  404:label('No matching record.','未找到匹配记录。'),
  408:label('Check the clock on this computer.','请核对电脑时钟。'),
  409:label('This operation conflicts with an existing state.','当前操作与已有状态冲突。'),
  410:label('The visit is no longer available.','本轮联调已关闭或超时。'),
  429:label('Trial capacity reached. Check existing work before retrying later.','试用额度暂满。稍后重试前先核对已有进度。'),
  503:label('The project relay is paused.','项目试用节点已暂停。')
 })[e.status]||({ENOENT:label('Check the path.','请核对路径。'),
 ERR_SQLITE_ERROR:label('Check the profile and close any other client first.','检查身份目录，先关闭正在使用它的其他客户端。')})[e.code]||
 label('Could not verify the result. Check the command, folder and connection.','结果无法核实。请检查命令、目录和网络。')
 const recovery=op==='stop'?label('Stop not confirmed by both sides. Retry stop with the original path.',
  '尚未确认双方停止。请沿用原目录重试 stop。'):
 op==='book'?label('Booking does not authorize work. Retry book with the same path.','预约不会批准执行。请用原目录重试 book。'):
 op==='verify'?label('Keep the original receipt and code.','保留原始回执和单独保存的联调码。'):
 ['approve','resume','collect'].includes(op)?label('Use status on the same folder. Resume only if approved and still active. Collect only a missing proof.',
 '先在原目录查 status。已批准且仍在有效期内才用 resume。只缺完成证明时用 collect。'):
 label('Run with --help for examples.','可运行 --help 查看示例。')
 if(json)console.error(JSON.stringify({confirmed:false,error:reason,recovery}))
 else console.error(reason+' '+recovery)
 process.exitCode=1
}
