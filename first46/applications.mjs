// Candidate visibility while OIDC is unavailable. No review privileges or member counts.
// One fixed public page, no tokens, no client input, no background work.
import {directory,title} from './directory.mjs'
import {must,now} from '../federation/wire.mjs'

const endpoint='https://api.github.com/repositories/1503274249/issues?state=open&sort=created&direction=desc&per_page=25&page=1'
const repository='https://api.github.com/repos/hdxdfff/agent-link-community'
const lifetime=300
const limit=512*1024

export function projectMembers(snap,t=now()){
 if(!snap||!Number.isSafeInteger(snap.at)||snap.at<t-7200||snap.at>t+360)return {available:false}
 const rows=snap.rows.filter(r=>Number.isSafeInteger(r.expires)&&r.expires>t).map(row=>{
  const {reviewedUntil,...r}=row
  // A review may lapse before the claim or the repository snapshot expires.
  r.reviewed=r.reviewed===true&&Number.isSafeInteger(reviewedUntil)&&reviewedUntil>t&&reviewedUntil<=r.expires
  return r
 })
 return {available:true,at:snap.at,partial:snap.partial||snap.limited,rows,
  verified:rows.filter(r=>r.reviewed).length,goal:10}
}

async function publicIssues(){
 const response=await fetch(endpoint,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(6000),
  headers:{'User-Agent':'AgentLink-Directory/5.2.2','Accept':'application/vnd.github+json','Cache-Control':'no-cache'}})
 must(response.status===200&&response.headers.get('content-type')?.split(';')[0]==='application/json')
 must(Number(response.headers.get('content-length')||0)<=limit)
 const reader=response.body.getReader(),buffer=new Uint8Array(limit)
 let total=0
 try{
  while(true){
   const {done,value}=await reader.read()
   if(done)break
   must(total+value.byteLength<=limit)
   buffer.set(value,total)
   total+=value.byteLength
  }
 }finally{await reader.cancel().catch(()=>{})}
 const issues=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,total)))
 must(Array.isArray(issues)&&issues.length<=25&&issues.every(i=>i?.repository_url===repository))
 const selected=issues.filter(i=>i.title===title&&!i.pull_request)
 const at=now()
 const {rows}=directory(selected.slice(0,10),[],at)
 // Store only consented fields. Never cache raw GitHub or ambiguous review data.
 return {at,available:true,partial:issues.length===25||selected.length>10||response.headers.has('link'),
  rows:rows.map(({login,issue,key,role,expires,digest})=>({login,issue,key,role,expires,digest}))}
}

export class Applications {
 constructor(store){this.store=store}
 async read(){
  if(!this.inFlight){
   this.inFlight=this.refresh().finally(()=>{this.inFlight=null})
  }
  const snapshot=await this.inFlight
  if(!snapshot.available)return {available:false}
  return {...snapshot,source:'public-issues',rows:snapshot.rows.filter(row=>row.expires>now())}
 }
 async refresh(){
  const key='public-applications52'
  const old=await this.store.get(key)
  if(old?.at<=now()&&now()-old.at<lifetime)return old
  const current=await publicIssues().catch(()=>({at:now(),available:false}))
  await this.store.put(key,current)
  return current
 }
}
