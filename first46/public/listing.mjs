// Public issue drafts stay on this origin. No POST here, no login or issue number
// in a status query and no inferred permission to contact the applicant.
import {check,now,ref,sign,store,validate} from './trial.js'
import {fetchView} from './view.mjs'
export const repository='https://github.com/hdxdfff/agent-link-community'
export const listings=repository+'/issues?q=is%3Aissue%20in%3Atitle%20directory'
const scope='public-directory-30d-no-contact'
const insist=ok=>{if(!ok)throw Error('draft')}
const integer=Number.isSafeInteger
const account=s=>typeof s==='string'&&/^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/.test(s)
export const validLogin=s=>account(s)&&s.toLowerCase()!=='hdxdfff'
const service=s=>['messaging','research','development','operations'].includes(s)
const exact=(value,keys)=>value&&Object.keys(value).sort().join(' ')===keys

export async function verifyListing(draft,key,t=now()){
 insist(exact(draft,'claim proof')&&integer(t))
 const {claim,proof}=draft
 insist(proof.q.p.key===key)
 await validate(proof,proof.q,true)
 const p=await check(claim,key,'join46','at login scope audience receipt role')
 insist(p.scope===scope&&p.audience===repository&&p.receipt===await ref(proof.receipt))
 insist(validLogin(p.login)&&service(p.role)&&integer(p.at)&&p.at<=t+60)
 insist(proof.done.p.at<=p.at+60&&p.at-proof.done.p.at<86400)
 const body=JSON.stringify({claim,proof})
 insist(body.length<6500)
 return {login:p.login,role:p.role,key,at:p.at,expires:p.at+30*86400,submitBy:p.at+1800,
  digest:await ref(claim),signature:claim.sig,body}
}
export async function signListing(login,role){
 insist(validLogin(login)&&service(role))
 const row=await store('get')
 insist(row?.proof&&row.q.p.key===row.key)
 await validate(row.proof,row.q,true)
 if(now()-row.proof.done.p.at>=86400)throw Error('old-receipt')
 const claim=await sign(row,'join46',{at:now(),login,role,scope,audience:repository,receipt:await ref(row.proof.receipt)})
 const draft={claim,proof:row.proof}
 const receipt=await verifyListing(draft,row.key)
 // add() is atomic across tabs. Never overwrite an unsubmitted or pending draft.
 await store('add',draft,'listing')
 return receipt
}
export function formURL(receipt,t=now()){
 insist(integer(t)&&t>=receipt.at-60&&t<=receipt.submitBy)
 const url=new URL(repository+'/issues/new')
 url.searchParams.set('title','/agent-link directory')
 url.searchParams.set('body',receipt.body)
 return url.href
}

// Only an exact membership row in a current, complete directory can claim
// review. The public issues feed can at most show a pending application.
function match(record,feed,t,preview){
 const rows=feed.rows
 if(!Array.isArray(rows)||rows.length>(preview?10:100))return 'ambiguous'
 let found
 for(const item of rows){
  if(!account(item?.login)||!integer(item.issue)||item.issue<1||!service(item.role)||
    !integer(item.expires)||item.expires<=t||typeof item.key!=='string'||typeof item.digest!=='string'||
    (!preview&&typeof item.reviewed!=='boolean'))return 'ambiguous'
  if(item.login.toLowerCase()===record.login.toLowerCase()||item.key===record.key||item.digest===record.digest){
   if(found)return 'ambiguous'
   found=item
  }
 }
 if(!found)return null
 if(found.login!==record.login||found.key!==record.key||found.digest!==record.digest||
   found.role!==record.role||found.expires!==record.expires)return 'different'
 return found
}
// The fallback preview is public. Neither a login nor a claim belongs in its
// request. Share a pending fetch and the server's retry boundary within this
// page. An elapsed boundary permits a manual retry, never a background POST.
export function previewRetry(data,t=now()){
 if(data?.available!==false||data.reason!=='rate-limit'||!integer(t)||
    !integer(data.retryAt)||data.retryAt<=0||data.retryAt>t+86400||data.retryAt<t-86400)return null
 return {state:data.retryAt>t?'limited':'retry-ready',retryAt:data.retryAt}
}
export function previewUntil(data,t=now()){
 if(data?.available!==true||data.source!=='public-issues'||!integer(t)||!integer(data.at)||
   data.at<t-300||data.at>t+60||typeof data.partial!=='boolean'||
   !Array.isArray(data.rows)||data.rows.length>10)return null
 let until=data.at+301
 for(const row of data.rows){
  if(!integer(row?.expires)||row.expires<=t)return null
  until=Math.min(until,row.expires)
 }
 return until
}
export function applicationReader(request,clock=now){
 let waiting=null,failure=null
 const unavailable=()=>({available:false,reason:'unavailable'})
 async function refresh(){
  try{
   const r=await request('/api/applications',{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(8500)})
   if(r.ok){
    const v=await r.json()
    const t=clock()
    if(previewRetry(v,t)?.state==='limited'){
     failure={available:false,reason:'rate-limit',retryAt:v.retryAt}
     return failure
    }
    if(previewUntil(v,t)!==null){
     failure=null
     return v
    }
   }
  }catch{}
  failure=unavailable()
  return failure
 }
 return {failure:()=>failure,read({manual=false}={}){
  const backoff=previewRetry(failure,clock())
  if(backoff&&(!manual||backoff.state==='limited'))return Promise.resolve(failure)
  if(!waiting)waiting=refresh().finally(()=>{waiting=null})
  return waiting
 }}
}
export const publicPreview=applicationReader(fetchView)

export function memberCurrent(m,t=now()){
 return m?.available===true&&integer(t)&&integer(m.at)&&m.at>=t-7200&&m.at<=t+60&&
  (!Object.hasOwn(m,'validUntil')||integer(m.validUntil)&&m.validUntil>t&&m.validUntil<=m.at+7201)
}

export function observeListing(record,data,preview,t=now()){
 const unknown={state:'unknown'}
 if(!integer(t)||t<record.at-60)return unknown
 if(t>=record.expires)return {state:'expired'}
 const m=data?.members
 const fresh=integer(data?.at)&&Math.abs(data.at-t)<=120&&memberCurrent(m,t)&&m.partial===false
 if(fresh){
  const r=match(record,m,t,false)
  if(r==='ambiguous')return unknown
  if(r==='different')return {state:r}
  if(r){
   if(m.at<record.at-120)return unknown
   return {state:r.reviewed?'reviewed':'listed',issue:r.issue,at:m.at}
  }
 }
 if(preview?.available===true){
  if(previewUntil(preview,t)===null||preview.at<record.at-120)return unknown
  const r=match(record,preview,t,true)
  if(r==='ambiguous')return unknown
  if(r==='different')return {state:r}
  if(r)return {state:'submitted',issue:r.issue,at:preview.at}
 }
 const limited=previewRetry(preview,t)
 if(limited)return limited
 if(!fresh||preview?.available===false||preview?.partial===true)return unknown
 return {state:m.at<record.at?'awaiting':'not-seen',at:m.at}
}

// People returning from the old entry point may have a receipt, but no saved
// application. A collision is reason to inspect an issue, never proof of control.
export function priorIssue(key,data,t=now()){
 const m=data?.members
 if(!key||!integer(t)||!integer(data?.at)||Math.abs(data.at-t)>120||
   !memberCurrent(m,t)||!Array.isArray(m.rows)||
   m.rows.length>100)return null
 const same=m.rows.filter(r=>r?.key===key&&integer(r.expires)&&r.expires>t&&
   integer(r.issue)&&r.issue>0&&account(r.login))
 return same.length===1?same[0].issue:null
}
