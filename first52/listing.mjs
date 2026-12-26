// A directory observation is never an authorization to contact or run an Agent.
import {isDeepStrictEqual} from 'node:util'
import {verifyRecord,root,title} from '../first46/directory.mjs'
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
