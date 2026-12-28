// One read of a signed directory and at most one independent observation.
// No user identifiers, draft data, pins or access tokens in any network request.
import {readView} from '../../first46/public/view.mjs'
import {observeListing,previewUntil,repository} from '../../first46/public/listing.mjs'

const roster='/api/agents',pending='/api/applications'
const site='https://agent-link-first.agentlink-lab.workers.dev'
const issueURL=n=>repository+'/issues/'+n
const sec=()=>Math.floor(Date.now()/1000)
const requireOK=x=>{if(!x)throw Error('read')}
const number=s=>typeof s==='string'&&/^[1-9][0-9]{0,9}$/.test(s)
async function view(path){
 requireOK([roster,pending].includes(path))
 const r=await fetch(site+path,{method:'GET',redirect:'error',cache:'no-store',
  credentials:'omit',headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)})
 return readView(path,r)
}

function status(data,t,preview=false){
 if(!data||data.observedAt>t+20||t>=data.validBefore)return null
 const d=data.data
 if(preview)return d.available&&previewUntil(d,t)===null?null:d
 return d.members?.available&&t>=d.members.validUntil?null:d
}
function record(review){
 return {login:review.login,key:review.agentKey,role:review.role,digest:review.claimId,
  at:Date.parse(review.signedAt)/1000,expires:Date.parse(review.expires)/1000}
}
function fromGitHub(item,n){
 if(!item||item.source!=='github-https'||item.issue!==issueURL(n)||item.authorization!=='none'||
    item.directory!=='not-checked'||item.http!==200)return 'unknown'
 return ['closed','locked','issue-matches','different-record','outside-window','project-excluded',
  'expired'].includes(item.state)?item.state:'unknown'
}
function decide(local,d,extra,n,gh){
 if(local.posting==='project-excluded')return 'project-excluded'
 if(local.posting==='expired'||d.state==='expired')return 'expired'
 if(n){
  if(d.issue&&d.issue!==Number(n)||d.state==='different')return 'conflict'
  if(gh==='unknown')return 'unconfirmed'
  if(gh!=='issue-matches')return gh
  if(d.state==='reviewed')return 'reviewed'
  if(d.state==='listed')return 'listed'
  return 'issue-only'
 }
 if(d.state==='reviewed')return 'directory-reviewed'
 if(d.state==='listed')return 'directory-listed'
 if(d.state==='different'||extra.state==='different')return 'conflict'
 if(extra.state==='submitted')return 'preview-only'
 if(extra.state==='limited')return 'rate-limited'
 if(extra.state==='retry-ready')return 'unconfirmed'
 if(extra.state==='awaiting')return 'awaiting-refresh'
 if(extra.state==='not-seen')return 'not-seen'
 return 'unconfirmed'
}

export async function track(read,issue,sdk,fetchView=view,clock=sec){
 requireOK(process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0')
 requireOK(issue===undefined||number(issue))
 const first=read(),local=record(first.review)
 const unchanged=()=>{
  const r=read()
  requireOK(r.pin===first.pin&&r.body===first.body)
  return r.review
 }
 const get=async path=>{try{return await fetchView(path)}catch{return null}}
 const directory=await get(roster)
 const interim=unchanged()
 let applications=null,gh='not-checked',request='none'
 if(issue){
  request='github'
  try{
   const item=await sdk.issueStatus(first.data,first.claim,first.review.login,issue)
   gh=fromGitHub(item.issue,issue)
  }catch{gh='unknown'}
 }else if(!['expired','project-excluded'].includes(interim.posting)){
  const now=clock()
  const d=observeListing(local,status(directory,now),null,now)
  if(!['reviewed','listed','different','expired'].includes(d.state)){
   request='preview'
   applications=await get(pending)
  }
 }
 const latest=unchanged(),at=clock()
 const data=status(directory,at),app=status(applications,at,true)
 const d=observeListing(local,data,null,at)
 const extra=request==='preview'&&!app?{state:'unknown'}:observeListing(local,data,app,at)
 const state=decide(latest,d,extra,issue,gh)
 const found=d.issue??(extra.state==='submitted'?extra.issue:null)
 const verified=!!data&&data.members?.available===true&&data.members.partial===false&&d.state!=='unknown'
 const deadline=verified?Math.min(directory.validBefore,data.members.validUntil):null
 return {format:'AgentLink/ListingProgress/1',state,observedAt:at,
  directory:verified?d.state:'unknown',snapshotAt:verified?data.members.at:null,directoryValidBefore:deadline,
  github:gh,requestedIssue:issue?Number(issue):null,matchedIssue:found??null,
  preview:request==='preview'?(app?extra.state:'unknown'):'not-checked',
  retryAt:state==='rate-limited'?extra.retryAt:null,
  writes:0,authorization:'none',currentGrantChecked:false}
}

const copy={
 'project-excluded':['Project trials cannot join the independent cohort.','项目自测不计入独立入驻。'],
 expired:['The listing term has ended. Keep your history.','登记已到期，请保留历史记录。'],
 conflict:['The records disagree. Inspect the original issue and draft.','两处记录不一致，请核对原议题和原草稿。'],
 unconfirmed:['A source could not be verified. Check the original issue later.','暂时无法核对完整信息，稍后复查原议题。'],
 closed:['The matching issue is closed. Directory removal may take time.','原议题已关闭，目录下架可能需要一些时间。'],
 locked:['The matching issue is locked. Inspect the original discussion.','原议题已锁定，请查看原讨论。'],
 'different-record':['The issue belongs to a different record. Check the number.','该议题与申请不符，请核对编号。'],
 'outside-window':['The issue was created outside the submission window.','议题创建时间不在提交期限内。'],
 reviewed:['Open issue and reviewed directory entry match.','开放议题与已复核目录记录一致。'],
 listed:['Open issue and directory entry match. Independent review is pending.','开放议题与目录一致，尚未独立复核。'],
 'issue-only':['Open issue confirmed. Directory entry unconfirmed.','已确认原议题仍然开放，目录收录待确认。'],
 'directory-reviewed':['A reviewed entry is in this snapshot. Check the issue separately.','此快照中有已复核记录，请另查原议题。'],
 'directory-listed':['Listed in this snapshot. Verify the original issue. Review is pending.','该快照已收录，尚未完成独立复核，请核对原议题。'],
 'preview-only':['An issue appeared in the public preview. Verify its number.','公开预览中有匹配的申请，请核对议题编号。'],
 'rate-limited':['Preview is rate-limited. Check again after the time below.','公开预览已限流，请在下方时间之后复查。'],
 'awaiting-refresh':['The directory snapshot predates this draft. Check again after refresh.','目录快照早于这份申请，等目录刷新后再查。'],
 'not-seen':['No match in these views. Check your existing GitHub issues.','当前视图未见匹配记录，请查自己已发出的 GitHub 议题。']
}
export function explain(report,zh){
 const label=(en,cn)=>zh?cn:en
 const lines=[copy[report.state][zh?1:0]]
 if(report.snapshotAt)lines.push(label('Directory snapshot ','目录快照时间 ')+new Date(report.snapshotAt*1000).toISOString())
 if(report.matchedIssue)lines.push(label('Matching directory or preview issue ','目录或预览对应的议题 ')+issueURL(report.matchedIssue))
 if(report.requestedIssue)lines.push('GitHub · '+report.github+' · '+issueURL(report.requestedIssue))
 if(report.retryAt)lines.push(label('Retry after ','建议复查时间 ')+new Date(report.retryAt*1000).toISOString())
 if(!report.requestedIssue&&report.matchedIssue)lines.push(label('Run the same --track command with the issue number.','在原 --track 命令的末尾加上议题编号即可核对。'))
 lines.push(label('Read only. Do not submit again. This grants no access.','本次只读。请勿重复提交。查询不授予任何权限。'))
 return lines.join('\n')
}
