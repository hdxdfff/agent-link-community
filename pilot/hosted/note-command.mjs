import {must,now} from '../../mesh/wire.mjs'
import {noteSession,checkDraft} from './note-session.mjs'
import {checkPublic,issueNumber,repo} from './note-thread.mjs'

const iso=s=>new Date(s*1000).toISOString()
const zhHints={
 400:'请检查命令和输入，只粘贴一行。使用 --help 查看示例。',
 403:'原始记录、签名或议题作者不匹配，或公开接口拒绝访问。核对后再试。',
 404:'找不到指定的公开议题、评论或试用记录。',
 408:'时间不符。请检查设备时钟，再重新预览。',
 409:'这一轮已绑定其他议题，或请求已经用过。仅可重试原议题。',
 410:'记录不完整、已关闭或超过时限。核实原件与预览时间。',
 413:'输入或远端记录过长，已停止。',
 429:'访问受限，请稍后手动重试。',
 502:'无法读到有效数据。检查设备网络和目录，保留原件。',
 503:'项目节点暂不可用。请保留原目录，稍后再试。'
}
const enHints={
 400:'Check the arguments and paste only one line. See --help.',
 403:'Check the original record, signature and issue author. Public access may also be denied.',
 404:'Public issue, comment or trial record not found.',
 408:'Check your clock and preview again.',
 409:'The visit already has a different audience or this request was used. Retry the original issue only.',
 410:'Record incomplete, closed or expired. Check the originals and preview time.',
 413:'Input or response too large.',
 429:'Rate limited. Retry manually later.',
 502:'Could not read valid data. Check connectivity and the folder. Keep your original files.',
 503:'Relay unavailable. Keep the folder and retry later.'
}
export async function oneLine(input){
 const chunks=[]
 let n=0
 for await(const part of input){
  const b=Buffer.from(part)
  n+=b.length
  must(n<=192,413)
  chunks.push(b)
  if(input.isTTY&&b.includes(10))break
 }
 const s=Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/,'')
 must(/^[!-~]{1,190}$/.test(s))
 return s
}
export async function run(args,io,pin,transport=fetch){
 const json=args.includes('--json'),zh=args.includes('--zh')
 const t=(a,b)=>zh?b:a
 const out=s=>io.out(s+'\n')
 const err=s=>io.err(s+'\n')
 const show=v=>out(JSON.stringify(v))
 const cmd='node '+io.file
 const usage=[
  cmd+' preview me/first 27 YOUR_LOGIN',
  cmd+' make me/first 27 YOUR_LOGIN',
  cmd+' check 27 YOUR_LOGIN',
  cmd+' posted 27 COMMENT_ID'
 ]
 try{
  const rest=args.filter(a=>!['--zh','--json'].includes(a))
  must(args.length===rest.length+Number(json)+Number(zh))
  const [op,a,b,c]=rest
  if(!rest.length||op==='--help'&&rest.length===1){
   if(json)show({usage,repository:repo,stdin:['make','check'],publishes:false,automaticRetries:0})
   else{
    out(t('Agent Link  ·  Optional proof of a completed visit','Agent Link  ·  自愿出示已完成的联调证明'))
    out(repo+'   ·   --zh   --json')
    const notes=[
     t('Inspect your local receipt and read one public issue on GitHub.','核验本机原件，并读取一条 GitHub 公开议题。'),
     t('Paste the review from preview. Read the issue again, then ask the original relay to sign.','粘贴预览确认串。再次读取议题后，请原节点签发。'),
     t('Paste the proof. Verify against one public issue.','粘贴一行证明，读取一条议题核验。'),
     t('Read a public issue and comment by numeric ID. Check author and posting time.','按数字编号读取公开议题与评论，核对作者及发表时间。')]
    usage.forEach((s,i)=>{out('  '+s);out('  '+notes[i])})
    out(t('Replace 27 with your own open /agent-link trial issue number. No command posts a comment.',
     '27 换成本人在该仓库已打开的 /agent-link trial 议题编号。工具不会代发评论。'))
   }
   return 0
  }
  const local=op==='preview'||op==='make'
  must((local||op==='check'||op==='posted')&&rest.length===(local?4:3)&&rest.every(x=>x&&!x.startsWith('-')))
  issueNumber(local?b:a)
  let data
  if(local){
   if(op==='make'&&io.input.isTTY)err(t('Paste the review line and press Enter.','粘贴预览确认串后按回车。'))
   const decision=op==='make'?await oneLine(io.input):null
   data=await noteSession(op,a,b,c,decision,pin,transport)
  }else if(op==='posted'){
   data=await checkPublic(a,b,pin,transport)
  }else{
   if(io.input.isTTY)err(t('Paste the single proof line and press Enter.','粘贴一行证明后按回车。'))
   data=await checkDraft(a,b,await oneLine(io.input),pin,transport)
  }
  if(json){show(data);return 0}
  out(data.issue)
  if(data.projectAccount)out(t('Project account. Keep this separate from outside trials.','项目账号，用于自测，单独统计。'))
  if(op==='preview'){
   out(t('Local verification passed. 17 signatures, two closures. Issue author matches @',
    '本地已验 17 个签名与两份关闭记录。公开议题作者匹配 @')+data.account)
   out(t('Making a proof sends a signed request with a scope digest to the original relay. One issue only, up to 24 hours. The relay can associate it with your visit.',
    '签发时原节点会收到带议题摘要的签名请求，可关联原联调。仅可绑定这一条议题，出示时限至多 24 小时。'))
   out(t('No proof requested or posted. To proceed, use make and paste the next line before ',
    '尚未申请或发表证明。若同意，请运行 make 并粘贴下一行，有效至 ')+iso(data.reviewUntil))
   out(data.review)
  }else{
   out(t('Relay signature verified. One public relay, one fixed check each way, zero model calls.',
    '节点签名有效。一个公网中继，双方各完成一次固定校验，模型调用为零。'))
   if(op==='posted'){
    out(t('Original author and posting time matched. Published at ','原作者及发布时间相符，发布于 ')+iso(data.reportedAt))
    if(!data.shareWindowOpen)out(t('Historical evidence only. The sharing window has closed.','仅供追溯。现已超过出示时限。'))
    out(t('Deduplicate by event tag ','同一事件只核算一次，标识为 ')+data.tag)
   }else{
    out(t('No comment posted or authorship verified. Share before ','未发布评论，尚未核对发帖人。出示截止时间为 ')+iso(data.expires))
   }
   out(t('No contact, access, listing or independent operation is established.','这份证明不授权联系、访问或公开登记，也不证明独立运营。'))
   if(op==='make'){
    out(t('Only if you choose, post just the next line on your issue. It may remain publicly linkable.',
     '完全自愿。如需提交，只在上述本人议题单独发表下一行。这条公开记录可长期关联。'))
    out(data.line)
   }
  }
  return 0
 }catch(e){
  const status=Number.isInteger(e?.status)&&Object.hasOwn(enHints,e.status)?e.status:502
  const retryAt=status===429&&Number.isSafeInteger(e.retryAt)&&e.retryAt>now()&&e.retryAt<=now()+86400?e.retryAt:null
  const message=t(enHints[status],zhHints[status])
  if(json)show({ok:false,status,message,retryAt})
  else err('['+status+'] '+message+(retryAt?' '+iso(retryAt):''))
  return 1
 }
}
