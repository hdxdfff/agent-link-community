#!/usr/bin/env node
// Global operator check. The public verification path loads no client,
// private directory, credentials, SQLite driver or relay configuration.
import {existsSync} from 'node:fs'
import {digest} from './protocol.mjs'
import {verifyFolder,saveFolder} from './check/records.mjs'

const args=process.argv.slice(2)
const zh=args.includes('--zh')
const msg=(en,cn)=>zh?cn:en
const usage=[
 'node pilot/ready.mjs [--save NEW_FOLDER] [--zh] [--json]',
 'node pilot/ready.mjs --verify FOLDER FINGERPRINT [--zh] [--json]',
 msg('Run a local exercise or check its five files with the original fingerprint. No cloud account. No deployment.',
     '本机演练，或用原指纹核对五个文件。无需云账号，不部署节点。')
].join('\n')
function parse(){
 const rest=[...args]
 let mode='run',folder,pin
 const seen=new Set()
 function take(){
  const value=rest.shift()
  if(!value||value.startsWith('-'))throw Error()
  return value
 }
 while(rest.length){
  const k=rest.shift()
  if(seen.has(k))throw Error()
  seen.add(k)
  if(k==='--json'||k==='--zh')continue
  if(k==='--help'&&args.length===(zh?2:1))return {mode:'help'}
  if(mode!=='run'||!['--verify','--save'].includes(k))throw Error()
  mode=k.slice(2)
  folder=take()
  if(mode==='verify'){
   pin=take()
   if(!digest(pin))throw Error()
  }
 }
 return {mode,folder,pin,json:seen.has('--json')}
}

function print(result){
 const live=!!result.localObservations
 const rows=live?
  msg(['Clean run','Recovered after exit','Host stopped after exit','Revoked before visit'],
      ['正常结束','中断后补收','中断后取消','来访前撤销']):
  msg(['Receipt 1','Receipt 2','Visitor and host stop','Two signed stops'],
      ['第 1 份回执','第 2 份回执','来访记录与等待方停止声明','双方停止声明'])
 console.log(msg('Agent Link  ·  Local operator check','Agent Link  ·  本机运营者自检'))
 for(const [i,r] of result.signedRecords.entries()){
  const state=msg({complete:'complete',cancelled:'cancelled',closed:'closed'},
                  {complete:'双方完成',cancelled:'已取消',closed:'已关闭'})[r.status]
  const counts=msg(r.signatures+' signatures, '+r.completionClosures+' completion proofs',
                   r.signatures+' 个签名，'+r.completionClosures+' 份完成证明')
  const n=result.localObservations?.[i]?.requests
  const observation=live?msg('  ·  '+n+' requests observed','  ·  观察到 '+n+' 次请求'):''
  console.log((i+1)+'  '+rows[i]+'  ·  '+state+'  ·  '+counts+observation)
 }
 if(live)console.log(msg('Restarts and counts are local observations. The schedule used a test clock.',
                         '重启与请求数来自本机观察。演练使用测试时钟。'))
 else console.log(msg('The fingerprint and signed statements match. The files cannot prove a crash or a request count.',
                      '指纹和签名记录匹配。仅凭这些文件无法证明进程中断或实际请求次数。'))
 if(result.mode!=='run')console.log(msg('Keep this fingerprint separately','请另外保存核对指纹')+'\n'+result.fingerprint)
 console.log(msg('This exercise grants no access or proof of separate ownership.',
                 '本次演练无授权效力，独立运营身份仍需双方确认。'))
 console.log(msg('For an agreed trial with another operator, read pilot/APPOINTMENT.md.',
                 '与另一位运营者约定联调前，请读 pilot/APPOINTMENT.md 的中文步骤。'))
}
let stage='args'
async function main(){
 const {mode,folder,pin,json}=parse()
 if(mode==='help'){console.log(usage);return}
 let report
 if(mode==='verify'){
  stage='verify'
  report=verifyFolder(folder,pin)
 }else{
  const [major,minor]=process.versions.node.split('.').map(Number)
  stage='version'
  if(major<22||(major===22&&minor<13)||(major===23&&minor<4))throw Error()
  if(mode==='save'){
   stage='exists'
   if(existsSync(folder))throw Error()
  }
  stage='run'
  if(!json&&process.stderr.isTTY)console.error(msg('Testing two temporary relays locally…','正在本机验证两个临时节点…'))
  const {rehearse}=await import('./check/rehearse.mjs')
  const local=rehearse()
  report=local.report
  if(mode==='save'){
   stage='save'
   const saved=saveFolder(folder,local.files)
   if(saved.fingerprint!==report.fingerprint)throw Error()
  }
 }
 const result={version:'AgentLink/LocalOperatorCheck/1',mode,...report}
 if(json)console.log(JSON.stringify(result))
 else print(result)
}
try{await main()}catch(e){
 const messages={
  args:usage,
  version:msg('Use Node.js 22.13+ LTS with node:sqlite.','请使用包含 node:sqlite 的 Node.js 22.13 或更高 LTS 版本。'),
  exists:msg('Choose a new folder. No files were replaced.','请选择全新目录。原有文件未覆盖。'),
  save:msg('Export not confirmed. Check permissions and try a fresh folder.','导出未确认。检查写入权限并换用新目录。'),
  run:msg('Local run incomplete. Check Node.js, private temporary storage and hard links.',
          '演练未完成。请检查 Node.js、私有临时目录和硬链接支持。'),
  verify:msg('No verdict. Check the separate fingerprint and all five original files.',
             '无法确认。请核对另存的指纹和五份原始文件。')
 }
 const context=stage==='run'?[e.phase,e.step].filter(Boolean).join(' / '):''
 console.error(messages[stage]+(context?' ('+context+')':''))
 process.exitCode=1
}
