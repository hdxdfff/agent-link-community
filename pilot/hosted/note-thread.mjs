// Read public metadata from two fixed GitHub REST routes. No credentials,
// follow-up links, issue text, remote instructions, comments or URLs are
// forwarded to the trial service. The service sees only a scope digest.
import {hash,must,now} from '../../mesh/wire.mjs'
import {positive} from '../protocol.mjs'
import {verifyLine} from './note.mjs'

export const repo='hdxdfff/agent-link-community'
const api='https://api.github.com/repos/'+repo+'/issues'
const issueRoot='https://github.com/'+repo+'/issues/'
const login=s=>typeof s==='string'&&s.length>=1&&s.length<=39&&
 /^[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*$/.test(s)
export function issueNumber(s){
 must(typeof s==='string'&&/^[1-9][0-9]{0,14}$/.test(s))
 return Number(s)
}
function date(s){
 must(typeof s==='string'&&/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/.test(s))
 const n=Date.parse(s)
 must(positive(n)&&new Date(n).toISOString()===s.slice(0,-1)+'.000Z')
 return n/1000
}
const author=u=>u?.type==='User'&&positive(u.id)&&login(u.login)
export function issueScope(issue,number,account){
 must(positive(number)&&login(account))
 must(issue?.number===number&&positive(issue.id)&&author(issue.user),403)
 must(issue.user.login.toLowerCase()===account.toLowerCase()&&issue.html_url===issueRoot+number,403)
 must(!Object.hasOwn(issue,'pull_request')&&issue.title==='/agent-link trial'&&
  issue.state==='open'&&issue.locked===false,403)
 const created=date(issue.created_at)
 must(created<=now()+45,408)
 const name=account.toLowerCase()
 const context=hash(JSON.stringify(['AgentLink/VisitNote/GitHub/1',repo,number,issue.id,issue.user.id,name,created]))
 return {number,account:name,created,context,projectAccount:name==='hdxdfff',issue:issueRoot+number}
}
async function get(path,transport){
 const r=await transport(api+path,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',
  headers:{accept:'application/vnd.github+json','user-agent':'AgentLink-Visit-Note/1'},
  signal:AbortSignal.timeout(12000)})
 if(r.status!==200){
  await r.body?.cancel()
  const after=r.headers.get('retry-after'),reset=r.headers.get('x-ratelimit-reset')
  const empty=r.headers.get('x-ratelimit-remaining')==='0'
  if(r.status===429||r.status===403&&(empty||after!=null)){
   const at=now()
   const retryAt=Math.max(/^[0-9]{1,5}$/.test(after)?at+Number(after):0,
    empty&&/^[0-9]{1,12}$/.test(reset)?Number(reset):0)
   throw Object.assign(Error('Public API limit'),{status:429,
    retryAt:retryAt>at&&retryAt<=at+86400?retryAt:null})
  }
  must(false,[403,404].includes(r.status)?r.status:502)
 }
 must(!r.redirected&&r.body&&r.headers.get('content-type')?.split(';')[0].trim()==='application/json',502)
 let n=0
 const chunks=[]
 for await(const chunk of r.body){
  n+=chunk.length
  must(n<=180000,413)
  chunks.push(chunk)
 }
 return JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks)))
}
export async function getScope(issue,account,transport=fetch){
 const n=issueNumber(issue)
 must(login(account))
 return issueScope(await get('/'+n,transport),n,account)
}

// An attestation may appear in several comments. Only one exact, unedited
// original-author post on the selected open thread is evidence. Never count
// comments. Do not conflate an author match with independent ownership.
export function matchComment(issue,comment,number,commentID,pin){
 const scope=issueScope(issue,number,issue?.user?.login)
 must(positive(commentID)&&comment?.id===commentID&&author(comment.user),403)
 must(comment.user.id===issue.user.id&&comment.user.login.toLowerCase()===scope.account,403)
 must(comment.issue_url===api+'/'+number&&comment.html_url===scope.issue+'#issuecomment-'+commentID,403)
 must(comment.created_at===comment.updated_at&&comment.performed_via_github_app==null,403)
 const when=date(comment.created_at)
 must(when>=scope.created&&when<=now()+45,408)
 const proof=verifyLine(comment.body,pin,scope.context,when)
 must(proof.issuedAt>=scope.created-45,410)
 return {...proof,authorMatched:true,projectAccount:scope.projectAccount,issue:scope.issue,
  reportedAt:when,shareWindowOpen:now()<proof.expires,independentReviewRequired:true}
}
export async function checkPublic(issue,comment,pin,transport=fetch){
 const number=issueNumber(issue),commentID=issueNumber(comment)
 const data=await get('/'+number,transport)
 issueScope(data,number,data?.user?.login)
 const posted=await get('/comments/'+commentID,transport)
 return matchComment(data,posted,number,commentID,pin)
}
