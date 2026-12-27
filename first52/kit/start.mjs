// Developer Kit. Offline unless --live and a new, local folder name are explicit.
// The publisher's ZIP digest must be checked separately, before running this file.
import {constants,closeSync,fstatSync,lstatSync,openSync,readSync,readdirSync,realpathSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const bundled='0d93b9e848038f58f94b58cbd6725b43a8d5b58e0149abaafeb74cc0f6fc2617'
const root=dirname(fileURLToPath(import.meta.url))
const hash=b=>createHash('sha256').update(b).digest('hex')
const ensure=(v,kind='evidence')=>{if(!v)throw Error(kind)}
const text=(zh,en,cn)=>zh?cn:en
const files=['original.json','complete.json','cancel.json']
const canonical=p=>process.platform==='win32'?p.toLowerCase():p
function local(p){
 const absolute=resolve(p)
 ensure(canonical(realpathSync.native(absolute))===canonical(absolute))
 if(process.platform==='win32')ensure(/^[A-Za-z]:\\/.test(absolute))
}
function read(p,limit,allowEmpty=false){
 const a=lstatSync(p)
 ensure(a.isFile()&&a.nlink===1&&(allowEmpty||a.size>0)&&a.size<=limit)
 local(p)
 const fd=openSync(p,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0))
 try{
  const b=fstatSync(fd)
  ensure(a.dev===b.dev&&a.ino===b.ino&&b.nlink===1&&b.isFile()&&b.size===a.size)
  const bytes=Buffer.alloc(b.size+1)
  let pos=0
  while(pos<bytes.length){
   const n=readSync(fd,bytes,pos,bytes.length-pos,null)
   if(!n)break
   pos+=n
  }
  ensure(pos===b.size)
  return bytes.subarray(0,pos)
 }finally{closeSync(fd)}
}
function verifyKit(){
 const bytes=read(join(root,'BUNDLED.sha256'),24000)
 ensure(hash(bytes)===bundled)
 const lines=bytes.toString('utf8').trimEnd().split('\n')
 for(const line of lines){
  const name=line.slice(66)
  // Four pinned Python package markers are empty. Evidence may never be empty.
  ensure(hash(read(join(root,name),200000,true))===line.slice(0,64))
 }
 return lines.length
}
function snapshot(dir){
 local(dir)
 ensure(lstatSync(dir).isDirectory())
 const names=readdirSync(dir)
 ensure(names.length===3&&files.every(name=>names.includes(name)))
 return files.map((name,i)=>hash(read(join(dir,name),i===0?512:32768)))
}
function validName(value){
 return typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(value)&&
  !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]|a2a|beacon|assistant|local|operator)$/i.test(value)
}
function usage(zh){
 return text(zh,'Use Node.js 22.23+ in the extracted kit. Only --live contacts Agent Link.',
  '解压后使用 Node.js 22.23+。只有 --live 会联系 Agent Link。')+'\n'+
 ['node start.mjs','node start.mjs --live my-trial','node start.mjs --check my-trial ORIGINAL_SHA256',
  'node start.mjs --operator'].map(s=>s+(zh?' --zh':'')).join('\n')+'\n'+
 text(zh,'Use one new local name, for example my-trial. Use --json for scripts.',
  '使用本机新目录名，例如 my-trial。脚本可加 --json。')
}

function parse(input){
 const zh=input.includes('--zh'),json=input.includes('--json')
 const args=input.filter(a=>!['--zh','--json'].includes(a))
 ensure(input.length===args.length+Number(zh)+Number(json)&&!(zh&&json),'usage')
 const [action='sample',name,pin]=args
 if(!args.length||args.length===1&&['--help','--operator'].includes(action))return {action,zh,json}
 ensure(validName(name)&&((action==='--live'&&args.length===2)||
  (action==='--check'&&args.length===3&&/^[0-9a-f]{64}$/.test(pin))),'usage')
 return {action,zh,json,name,pin}
}

async function trial(options,count){
 const {action,name,pin}=options
 const live=action==='--live',sample=action==='sample'
 const dir=sample?join(root,'beacon','sample-tasks'):resolve(name)
 // Check the publisher's sample with both readers before opening a new trial.
 const client=await import(pathToFileURL(join(root,'beacon','task.mjs')).href)
 const mcp=await import(pathToFileURL(join(root,'assistant','agent-link-mcp.mjs')).href)
 async function pair(folder,expected){
  const before=snapshot(folder)
  if(expected)ensure(before[0]===expected)
  const result=client.review(folder)
  const record=await mcp.main(['check','tasks',...files.map(f=>join(folder,f))])
  ensure(result.verified&&result.signatures===4&&result.workspaces===1&&result.authorization==='none')
  ensure(result.states.join(',')==='TASK_STATE_COMPLETED,TASK_STATE_CANCELED')
  ensure(record.verified&&record.codeMatched&&record.signatures===4&&record.outcome==='completed_and_canceled'&&
   record.distinctRecords===2&&record.authorization==='none'&&record.historyOnly)
  ensure(snapshot(folder).every((value,i)=>before[i]===value))
  return {originalSha256:before[0],states:result.states,signatures:4,distinctTasks:2}
 }
 let observation
 if(live){
  local(process.cwd())
  try{lstatSync(dir);throw Error('exists')}catch(e){if(e.code!=='ENOENT')throw Error('exists')}
  await pair(join(root,'beacon','sample-tasks'))
  const value=await client.runTasks(dir)
  observation=value.liveObservation
  ensure(observation.trialClosed&&observation.readAfterClose===401&&observation.duplicateReturnedSameTask)
 }
 const data=await pair(dir,pin)
 return {format:'AgentLink/DeveloperCheck/1',verified:true,checkedFiles:count,
  source:live?'public':sample?'sample':'saved',readers:['beacon','mcp'],...data,
  authorization:'none',modelCalls:0,independentOwnerVerified:false,
  ...(observation?{liveObservation:observation}:{})}
}

async function main(input){
 const options=parse(input)
 const {action,zh,json,name}=options
 if(action==='--help')return console.log(usage(zh))
 const [major,minor]=process.versions.node.split('.').map(Number)
 ensure(major>22||major===22&&minor>=23,'version')
 let count
 try{count=verifyKit()}catch{throw Error('kit')}
 if(action==='--operator'){
  const {spawnSync}=await import('node:child_process')
  const res=spawnSync(process.execPath,[join(root,'operator','pilot','ready.mjs'),...(zh?['--zh']:json?['--json']:[])],
   {timeout:120000,encoding:'utf8',windowsHide:true})
  ensure(res.status===0,'operator')
  return process.stdout.write(res.stdout)
 }
 const report=await trial(options,count)
 if(json)return console.log(JSON.stringify(report))
 const intro=report.source==='sample'?text(zh,'Offline sample','离线样例'):
  report.source==='public'?text(zh,'Public trial','公网试用'):text(zh,'Saved records · offline','已存记录 · 离线核对')
 console.log('Agent Link  ·  '+intro)
 console.log(text(zh,'1 completed  ·  1 canceled  ·  4 signatures verified by both readers',
  '一项完成  ·  一项取消  ·  两个读取器核对了同一组 4 份签名'))
 console.log(text(zh,'No model calls. No ongoing access.','本次未调用模型，没有持续授权。'))
 if(report.source==='sample'){
  console.log(text(zh,'To send two random checksum tasks to the public service, run',
   '若要向公网发送两条随机校验任务，请单独运行'))
  console.log('node start.mjs --live my-trial'+(zh?' --zh':''))
 }else if(report.source==='public'){
  console.log(text(zh,'Trial closed. A repeated submission returned the same task. A later read returned HTTP 401.',
   '试用空间已关闭。重复提交返回原任务，关闭后读取返回 HTTP 401。'))
  console.log(text(zh,'Keep this command separately for offline verification.','请把这条命令单独保存，供以后离线核对。'))
  console.log('node start.mjs --check '+name+' '+report.originalSha256+(zh?' --zh':''))
 }
}
main(process.argv.slice(2)).catch(e=>{
 const zh=process.argv.includes('--zh')
 const errors=new Map([
  ['usage',usage(zh)],
  ['version',text(zh,'Use Node.js 22.23+ LTS.','请使用 Node.js 22.23+ LTS。')],
  ['kit',text(zh,'Kit changed or incomplete. Check the ZIP checksum and extract a fresh copy.','工具包有改动或不完整。核对 ZIP 摘要后重新解压。')],
  ['exists',text(zh,'Folder exists or is unavailable. No public trial started. Keep your records and use --check.',
   '目录已存在或不可用。没有发起试用，保留原记录并用 --check 核对。')],
  ['operator',text(zh,'No operator verdict. Check local SQLite and private temp folder access.',
   '联调演练未完成。请检查 SQLite 和私有临时目录权限。')],
 ])
 const failed=text(zh,'No verdict. Check the three original files and the separately saved SHA-256. Do not resubmit.',
  '未能核对。检查三个原始文件和单独留存的 SHA-256。请勿重复提交。')
 const stopped=text(zh,'Trial not confirmed. Keep any saved files. No automatic retry. An unclosed trial expires within 30 minutes.',
  '本次试用未确认。保留已有文件，程序不会自动重试。未关闭的空间会在 30 分钟内过期。')
 console.error(errors.get(e.message)??(process.argv.includes('--live')?stopped:failed))
 process.exitCode=1
})
