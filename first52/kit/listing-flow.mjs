// Only a separate, confirmed terminal action may create one public issue.
// No account identifiers, proofs or GitHub credentials go to Agent Link here.
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {closeSync,fsyncSync,lstatSync,openSync,writeFileSync} from 'node:fs'
import {isDeepStrictEqual} from 'node:util'
import {join} from 'node:path'
import {createInterface} from 'node:readline/promises'

const repo='hdxdfff/agent-link-community',target='repos/'+repo
const home='https://github.com/'+repo,api='https://api.github.com/'+target
const title='/agent-link directory'
const need=(ok,why='review')=>{if(!ok)throw Error(why)}
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
const hash=s=>createHash('sha256').update(s).digest('hex')
const num=n=>Number.isSafeInteger(n)&&n>0
const role=x=>['development','research','messaging','operations'].includes(x)
const validLogin=s=>typeof s==='string'&&/^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/.test(s)
const msg=(zh,en,cn)=>zh?cn:en

// The launcher checks the original two-file pin and both signature chains
// again on every read. No file path or request target comes from the claim.
export function preview(selection){
 const {review,body,pin}=selection
 need(review&&validLogin(review.login)&&role(review.role)&&hex(review.claimId)&&hex(pin))
 need(review.scope==='public-directory-30d-no-contact'&&review.issueTitle===title)
 need(typeof body==='string'&&Buffer.byteLength(body)<6500&&/^[\x20-\x7e]+$/.test(body))
 const parsed=JSON.parse(body)
 need(JSON.stringify(parsed)===body&&Object.keys(parsed).sort().join()==='claim,proof')
 const p=parsed.claim.p
 need(p.audience===home&&p.scope===review.scope&&p.role===review.role&&p.login===review.login)
 need(parsed.proof.q.p.key===review.agentKey)
 return {login:review.login,role:review.role,posting:review.posting,claimId:review.claimId,agentKey:review.agentKey,
  expires:review.expires,submitBy:review.submitBy,bodySha256:hash(body),bodyBytes:Buffer.byteLength(body),
  repository:home,title,manual:review.posting==='ready'?home+'/issues/new?title='+encodeURIComponent(title):null,
  authorization:'none',directoryChecked:false,submitted:false}
}
function fresh(read,expected){
 const row=read(),state=preview(row)
 need(state.posting==='ready'&&state.login.toLowerCase()!=='hdxdfff','window')
 const now=Date.now(),end=Date.parse(state.submitBy)
 need(Number.isSafeInteger(end)&&end>now+15000&&end<=now+1800000,'window')
 if(expected)need(isDeepStrictEqual(row,expected),'changed')
 return row
}
function account(user,login){
 need(user?.login===login&&user.type==='User'&&num(user.id),'account')
 return user.id
}
function validateRepo(r){
 need(r?.id===1503274249&&r.full_name===repo&&r.html_url===home&&r.private===false&&
  r.archived===false&&r.disabled===false&&r.has_issues===true,'repo')
}
function inspectRows(rows,login,id,body){
 need(Array.isArray(rows)&&rows.length<100,'history')
 for(const row of rows){
  need(row?.repository_url===api&&row.user?.login===login&&row.user.id===id&&
   row.user.type==='User'&&num(row.number)&&typeof row.title==='string'&&
   (row.state==='open'||row.state==='closed')&&(row.body===null||typeof row.body==='string'),'history')
  if('pull_request'in row)continue
  // An active application can be reviewed or withdrawn first. Never reopen a
  // closed application by publishing its original signed claim again.
  let same=false
  try{same=isDeepStrictEqual(JSON.parse(row.body),JSON.parse(body))}catch{}
  need(!same&&!(row.state==='open'&&row.title.trim().toLowerCase()===title),'existing')
 }
}
function checkPosted(row,id,record){
 const {review,body}=record
 const created=Date.parse(row?.created_at),at=Date.parse(review.signedAt)
 need(num(row?.number)&&row.user?.id===id&&row.user.type==='User'&&row.user.login===review.login&&
  row.repository_url===api&&row.html_url===home+'/issues/'+row.number&&row.state==='open'&&
  row.locked===false&&row.title===title&&row.body===body&&!('pull_request'in row)&&
  created>=at-60000&&created<=Date.parse(review.submitBy),'uncertain')
 return row.number
}

// Injected I/O in tests has no credentials and cannot contact GitHub. This
// state machine never retries a POST, including after an uncertain response.
export async function submitOnce(read,io){
 need(io.terminal===true,'terminal')
 const record=fresh(read),intro=preview(record),{login}=intro
 const check=()=>{
  const id=account(io.get('user'),login)
  validateRepo(io.get(target))
  inspectRows(io.get(target+'/issues?state=all&per_page=100&creator='+login),login,id,record.body)
  return id
 }
 const id=check()
 const phrase='PUBLISH '+login+' '+intro.bodySha256.slice(0,12)
 need(await io.confirm(intro,phrase)===phrase,'cancelled')
 need(check()===id&&account(io.get('user'),login)===id,'account')
 fresh(read,record)
 io.reserve(record.pin)
 try{
  fresh(read,record)
  const created=io.create(target+'/issues',{title,body:record.body})
  const number=checkPosted(created,id,record)
  const live=io.get(target+'/issues/'+number)
  need(checkPosted(live,id,record)===number&&live.created_at===created.created_at,'uncertain')
  return {...intro,submitted:true,issue:home+'/issues/'+number,number,source:'github-readback'}
 }catch{throw Error('uncertain')}
}

export function attempted(pin){
 need(hex(pin))
 try{
  lstatSync(join(process.cwd(),'.agent-link-submission-'+pin))
  return true
 }catch(e){
  if(e.code==='ENOENT')return false
  throw Error('marker')
 }
}
export function reserveOnce(pin){
 need(hex(pin))
 // A sibling marker leaves the two pinned files untouched. If the response
 // is lost, the only next step is to inspect the original issue.
 let fd
 try{
  fd=openSync(join(process.cwd(),'.agent-link-submission-'+pin),'wx',0o600)
  writeFileSync(fd,'Agent Link directory · check the original GitHub issue before any further action.\n')
  fsyncSync(fd)
 }catch{throw Error('marker')}finally{if(fd!==undefined)closeSync(fd)}
}

function github(){
 // Never resolve an arbitrary gh.cmd, executable from the trial folder or
 // shell alias. Nonstandard installations can use the manual route.
 const binaries=process.platform==='win32'?['C:\\Program Files\\GitHub CLI\\gh.exe']:
  ['/usr/bin/gh','/usr/local/bin/gh','/opt/homebrew/bin/gh']
 const exe=binaries.find(path=>{
  try{return lstatSync(path).isFile()||lstatSync(path).isSymbolicLink()}catch{return false}
 })
 need(exe,'cli')
 function request(path,body){
  const args=['api','--hostname','github.com','--method',body?'POST':'GET',
   '-H','Accept: application/vnd.github+json',path]
  if(body)args.push('--input','-')
  if(path==='user')args.push('--jq','{id,type,login}')
  if(path===target)args.push('--jq','{id,full_name,html_url,private,archived,disabled,has_issues}')
  const env={...process.env,GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1',GH_NO_EXTENSION_UPDATE_NOTIFIER:'1'}
  delete env.GH_DEBUG
  const r=spawnSync(exe,args,{input:body?JSON.stringify(body):undefined,
   stdio:['pipe','pipe','pipe'],shell:false,env,encoding:'utf8',windowsHide:true,
   timeout:15000,maxBuffer:2097152})
  need(!r.error&&r.status===0,'cli')
  try{return JSON.parse(r.stdout)}catch{throw Error('cli')}
 }
 return {get:path=>request(path),create:(path,body)=>request(path,body)}
}
export async function publish(read,zh){
 need(process.stdin.isTTY===true&&process.stdout.isTTY===true&&process.stderr.isTTY===true&&!process.env.CI,'terminal')
 fresh(read)
 return submitOnce(read,{...github(),terminal:true,reserve:reserveOnce,confirm:async(info,phrase)=>{
  console.log(msg(zh,'One public issue on GitHub','将在 GitHub 公开一条议题'))
  console.log(info.repository+' · '+info.title)
  console.log('@'+info.login+' · '+info.role+' · '+info.agentKey)
  console.log('listing.json · '+info.bodyBytes+' bytes · SHA-256 '+info.bodySha256)
  console.log(msg(zh,'The issue includes the signed trial transcript. The GitHub issue may remain public after the listing expires.',
   '议题包含签名试用记录。登记到期后，GitHub 议题仍可能公开。'))
  console.log(msg(zh,'No contact permission or model access. Submit by ','不授予通信和推理权限。最迟提交时间 ')+info.submitBy)
  console.log(msg(zh,'Inspect listing.json first. Keep the same GitHub account. Press Enter to cancel.',
   '请先查看 listing.json，保持当前 GitHub 账号不变。直接回车取消。'))
  const rl=createInterface({input:process.stdin,output:process.stdout,historySize:0,terminal:true})
  try{
   return await rl.question(msg(zh,'To publish, type ','若同意公开，请输入 ')+phrase+'\n> ',
    {signal:AbortSignal.timeout(90000)})
  }catch{return ''}finally{rl.close()}
 }})
}
export function guidance(kind,zh){
 const messages={
  terminal:['Public submission requires an interactive terminal. No issue was sent.','公开提交须在交互终端确认。本次未发出申请。'],
  window:['The draft is ineligible, expired or about to expire. No submission.','申请不符合条件或已临近截止。本次未提交。'],
  account:['The active GitHub account must match the signed login exactly. No submission.','当前 GitHub 账号须与签名中的用户名完全一致。本次未提交。'],
  cli:['Check the official GitHub CLI installation and sign-in, or use the manual instructions. No submission.','请核对 GitHub CLI 安装与登录，也可以按指南手动登记。本次未提交。'],
  repo:['Cannot confirm the public repository. No submission.','无法确认官方仓库。本次未提交。'],
  history:['Cannot rule out an existing application. Check your issues first. No submission.','无法排除已有申请。请先查看自己已发的议题。本次未提交。'],
  existing:['Found a matching or open application. Check the existing issue. No submission.','已有相同记录或开放的申请。请检查原议题。本次未提交。'],
  marker:['Check your existing issues and local submission marker. No new issue sent.','请检查已有议题及本机提交标记。本次未新增议题。'],
  cancelled:['Cancelled before posting.','已取消，本次未公开提交。'],
  changed:['The saved application changed. No submission.','原始申请已改动。本次未提交。'],
  uncertain:['Submission unconfirmed. Keep the marker. Check your original issue. Do not resubmit.',
   '提交结果未确认。请保留本机标记并检查已有议题。请勿再次提交。'],
  read:['No verified response. Retain the original draft and use the same read command later.',
   '尚无可验证的回复。保留草稿，稍后使用原查询命令复查。'],
  review:['Check both proof.json and listing.json and your saved digest. No verified draft.',
   '请检查原始 proof.json、listing.json 和单独保存的摘要。未核对到有效申请。']
 }
 return msg(zh,...(Object.hasOwn(messages,kind)?messages[kind]:messages.review))
}

// Preflight never forwards the draft to a service. Directory and single-issue
// reads use separate, fixed GET targets from the pinned First Link client.
export async function runListing(read,options,sdk){
 const {action,name,pin,issue,zh,json}=options
 const before=read(),initial=preview(before)
 if(action==='--track'){
  const {track,explain}=await import('./tracking.mjs')
  const progress=await track(read,issue,sdk)
  if(['unconfirmed','rate-limited'].includes(progress.state))process.exitCode=2
  if(['conflict','different-record'].includes(progress.state))process.exitCode=3
  return console.log(json?JSON.stringify(progress):explain(progress,zh))
 }
 if(action==='--review'||action==='--publish-listing'){
  initial.attemptOnFile=attempted(before.pin)
  if(initial.attemptOnFile){
   need(action!=='--publish-listing','marker')
   initial.posting='check-original'
   initial.manual=null
  }
 }
 let result=initial
 if(action==='--publish-listing'){
  result=await publish(read,zh)
 }else if(action==='--issue'||action==='--directory'){
  try{
   const {data,claim}=before,login=initial.login
   if(action==='--issue'){
    const observed=await sdk.issueStatus(data,claim,login,issue)
    result={...initial,github:observed.issue}
   }else{
    const {summary}=await sdk.captureDirectory(claim,login)
    need(summary.verified===true&&summary.source==='signed-directory'&&
     summary.historyOnly===false&&summary.authorization==='none')
    result={...initial,directoryChecked:true,directory:summary}
   }
   // The signed submission deadline can pass while the GET is in flight.
   const current=read()
   need(before.pin===current.pin&&before.body===current.body)
   result.posting=current.review.posting
  }catch{throw Error('read')}
 }else need(action==='--review')
 if(json)return console.log(JSON.stringify(result))
 const command=(flag,suffix='')=>'node start.mjs '+flag+' '+name+' '+pin+suffix+(zh?' --zh':'')
 if(result.submitted){
  console.log(msg(zh,'GitHub read the new issue back. Directory review is separate.',
   '已从 GitHub 读回新议题。目录审核另行进行。'))
  console.log(result.issue)
  console.log(command('--track',' '+result.number))
  console.log(command('--issue',' '+result.number))
 }else if(result.github){
  console.log(msg(zh,'GitHub issue','GitHub 议题')+' · '+result.github.state)
  console.log(result.github.issue)
  console.log(msg(zh,'Only the issue was checked. Do not submit again.','本次只核对议题，请勿重复提交。'))
 }else if(result.directory){
  const d=result.directory
  console.log(msg(zh,'Signed directory','签名目录')+' · '+d.stateAtObservation)
  console.log(msg(zh,'Snapshot time ','快照时间 ')+new Date(d.snapshotAt*1000).toISOString())
  if(d.issue)console.log(d.issue)
  console.log(msg(zh,'One snapshot, no contact or inference rights. Missing entries may still be waiting for refresh.',
    '此结果反映一次快照，不授予通信或推理权限。尚未出现的申请可能仍在等待刷新。'))
  return
 }else{
  console.log(msg(zh,'Private review · no network','本机预检 · 全程离线')+' · '+initial.posting)
  console.log('@'+initial.login+' · '+initial.role+' · '+initial.agentKey)
  console.log('listing.json · '+initial.bodyBytes+' bytes · SHA-256 '+initial.bodySha256)
  if(initial.attemptOnFile){
   console.log(msg(zh,'A local attempt marker exists. Keep it and check the original issue. Do not submit again.',
    '已有提交尝试标记。保留标记，先核对原申请，请勿再次提交。'))
   console.log(command('--track'))
  }else if(initial.posting==='ready'){
   console.log(msg(zh,'Submit by ','最迟提交时间 ')+initial.submitBy)
   console.log(msg(zh,'Optional public GitHub issue. This shares the signed trial, login, public key and role.',
    '可自愿公开 GitHub 议题。这将公开签名试用记录、用户名、公钥和类别。'))
   console.log(msg(zh,'Inspect listing.json first. Keep proof.json private. Choose ONE route.',
    '请先查看 listing.json，另行保管 proof.json。以下两种方式只选一种。'))
   console.log(msg(zh,'1. With GitHub CLI and confirmation in this terminal','1. 用 GitHub CLI 在本机终端确认'))
   console.log(command('--publish-listing'))
   console.log(msg(zh,'2. Or use the same account in your browser. Paste only listing.json as plain text.',
    '2. 或在浏览器用同一账号登录，正文只粘贴 listing.json 纯文本。'))
   console.log(initial.manual)
  }else{
   console.log(msg(zh,'Do not post this draft. You can still check its history.','这份草稿不能提交，仍可核对历史。'))
   if(initial.posting==='window-closed')console.log(command('--track'))
  }
 }
 console.log(msg(zh,'Read the signed directory','查询签名目录'))
 console.log(command('--directory'))
}
