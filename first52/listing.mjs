// A directory observation is never an authorization to contact or run an Agent.
import {isDeepStrictEqual} from 'node:util'
import {verifyRecord,root,title,readClaim} from '../first46/directory.mjs'
import {must,now} from '../federation/wire.mjs'

export const directoryURL='https://agent-link-first.agentlink-lab.workers.dev/api/agents'
export const validLogin=value=>typeof value==='string'&&/^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/.test(value)
export const instant=t=>new Date(t*1000).toISOString().slice(0,19)+'Z'

// Call after verifying the service transcript. An old claim can be authentic
// even when a new issue would be too late. Evaluate these facts separately.
export function reviewClaim(proof,draft,login,at=now()){
  must(validLogin(login)&&isDeepStrictEqual(proof,draft.proof))
  const issued=draft.claim.p.at
  must(Number.isSafeInteger(at)&&Number.isSafeInteger(issued)&&issued>=0&&issued<=at+60)
  const {key,role,expires,digest}=verifyRecord(draft,login,issued,issued)
  const submitBy=issued+1800
  const posting=login.toLowerCase()==='hdxdfff'?'project-excluded':
    at>=expires?'expired':at>submitBy?'window-closed':'ready'
  return {login,role,agentKey:key,claimId:digest,scope:draft.claim.p.scope,posting,
    signedAt:instant(issued),submitBy:instant(submitBy),expires:instant(expires),issueTitle:title,
    newIssue:root+'/issues/new?title='+encodeURIComponent(title),writes:0}
}

export function observation(local,data,at=now()){
  const m=data?.members
  const unknown={state:'unknown',source:'directory-https'}
  if(!Number.isSafeInteger(data?.at)||Math.abs(data.at-at)>120||
    m?.available!==true||m.partial!==false||!Number.isSafeInteger(m.at)||
    m.at<data.at-7200||m.at>data.at+60||!Array.isArray(m.rows)||m.rows.length>100)return unknown
  const snapshot=instant(m.at)
  const matches=[]
  for(const row of m.rows){
    if(!validLogin(row?.login)||typeof row.key!=='string'||typeof row.digest!=='string'||
       !Number.isSafeInteger(row.issue)||row.issue<1||!Number.isSafeInteger(row.expires)||
       row.expires<=data.at||typeof row.reviewed!=='boolean')return unknown
    if(row.login.toLowerCase()===local.login.toLowerCase()||row.digest===local.claimId||row.key===local.agentKey)matches.push(row)
  }
  if(matches.length>1)return unknown
  const base={source:unknown.source,snapshot}
  if(local.posting==='project-excluded'||local.posting==='expired')return {...base,state:local.posting}
  if(!matches.length)return {...base,state:m.at<Date.parse(local.signedAt)/1000?'awaiting-refresh':'not-observed'}
  const r=matches[0]
  if(m.at+120<Date.parse(local.signedAt)/1000)return unknown
  if(r.login!==local.login||r.role!==local.role||r.digest!==local.claimId||
     r.key!==local.agentKey||r.expires!==Date.parse(local.expires)/1000)return {...base,state:'different-record'}
  return {...base,state:r.reviewed?'listed-reviewed':'listed-unreviewed',issue:root+'/issues/'+r.issue}
}

// Optional, explicit single-issue check. No registration, review or permission.
const repoAPI='https://api.github.com/repos/hdxdfff/agent-link-community'
export const issueNumber=n=>typeof n==='string'&&/^[1-9][0-9]{0,9}$/.test(n)
export function issueObservation(local,draft,number,row,at=now()){
 must(issueNumber(number))
 const base={source:'github-https',issue:root+'/issues/'+number,directory:'not-checked',authorization:'none'}
 const state=s=>({...base,state:s})
 if(!row||row.repository_url!==repoAPI||row.html_url!==base.issue||row.number!==Number(number)||
    'pull_request' in row||!Number.isSafeInteger(row.user?.id)||row.user.id<1||
    !['open','closed'].includes(row.state)||typeof row.locked!=='boolean')return state('unknown')
 if(row.user.type!=='User'||row.user.login!==local.login||row.title!==title||
    typeof row.body!=='string'||row.body.length>=6500)return state('different-record')
 try{
  // Compare the complete signed draft, including all eight proof messages.
  if(!isDeepStrictEqual(readClaim(row.body),draft))return state('different-record')
 }catch{return state('different-record')}
 if(row.state==='closed')return state('closed')
 if(row.locked)return state('locked')
 const created=Date.parse(row.created_at)/1000
 if(!Number.isSafeInteger(created)||created<0||created>at+60||instant(created)!==row.created_at)return state('unknown')
 const signed=draft.claim.p.at
 if(created<signed-60||created>signed+1800)return state('outside-window')
 if(local.login.toLowerCase()==='hdxdfff')return state('project-excluded')
 if(at>=signed+30*86400)return state('expired')
 return state('issue-matches')
}
export async function issueLookup(local,draft,number,responseJSON){
 must(issueNumber(number))
 const r=await fetch(repoAPI+'/issues/'+number,{method:'GET',credentials:'omit',redirect:'error',
  headers:{Accept:'application/vnd.github+json','User-Agent':'AgentLink-First-Link/1.2'},
  cache:'no-store',signal:AbortSignal.timeout(15000)})
 let row=null
 if(r.status===200&&r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json'){
  row=await responseJSON(r,131072)
 }else await r.body?.cancel()
 const issue=issueObservation(local,draft,number,row)
 issue.http=r.status
 return {local,issue}
}
