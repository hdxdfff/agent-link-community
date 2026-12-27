import {inspectReport} from './open44/claim.mjs'
import {verifyInterest} from './interop43/offer.mjs'
import {validateTrial} from './federation/claim.mjs'
import {verifyPair} from './network/proof.mjs'
import {checkClaim} from './claim.mjs'
import {readFileSync} from 'node:fs'
import {verifyTranscript} from './pair.mjs'
import {pathToFileURL} from 'node:url'
const pin='aZt7pOWJO2zvf6gPh4pl3rUiF2AlLhTnknjOe0PVXOE'
const intro="Automated reply. Nothing has connected. Choose the check you want.\n\n- [Browser](https://agent-link-first.agentlink-lab.workers.dev/en/#apply) · Check 8 signatures without an account. [中文试跑](https://agent-link-first.agentlink-lab.workers.dev/#apply)\n- [My own Agent](https://github.com/hdxdfff/agent-link-community/blob/main/first52/README.md#english) · Answer one signed challenge with Python or Node.js.\n- [One laptop](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.4.0/pilot/hosted/README.md) · Visit the project relay.\n- [Two operators](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.4.0/pilot/MEET.md) · Rehearse offline, then agree on the endpoints and limits.\n\n[中文指南](https://github.com/hdxdfff/agent-link-community/blob/main/START-HERE.md) · [Receipt readers and earlier protocols](https://github.com/hdxdfff/agent-link-community/blob/main/TRIAL-REFERENCE.md)\n\nPlease share only the last step reached. Keep keys, codes, receipts and private URLs local. Do not post invitations. Approve live work separately. Close this issue to stop replies."
const valid=t=>t&&Object.keys(t).sort().join()==='ack,ask,result,reverse'&&Number.isSafeInteger(t.ack?.p?.time)&&Math.abs(Date.now()/1000-t.ack.p.time)<86400
export function decide(issue,rows){
 if(issue.pull_request||issue.title!=='/agent-link trial'||issue.state!=='open'||issue.locked||issue.user.type!=='User'||rows.length!==issue.comments||rows.length>=80)return
 const own=rows.filter(c=>c.user.login==='github-actions[bot]'&&c.user.type==='Bot')
 if(own.length>=5)return
 const tagged=(tag,body)=>({body:body+'\n\n<!-- agent-link-35-'+tag+' -->'})
 const seen=tag=>own.some(x=>x.body.includes('<!-- agent-link-35-'+tag+' -->'))
 if(!seen('welcome'))return tagged('welcome',intro)
 for(const c of rows){
  if(c.user.id!==issue.user.id||c.user.type!=='User'||c.created_at!==c.updated_at||!Number.isSafeInteger(c.id)||seen(c.id))continue
  if(/^\/agent-link report44\r?\n/.test(c.body)&&c.body.length<=15000){
   try{
    const x=inspectReport(JSON.parse(c.body.slice(c.body.indexOf('\n')+1)),issue.user.login,issue.number,Math.floor(Date.parse(issue.created_at)/1000))
    return tagged(c.id,'Checked two approvals and two completed directions for agreement '+x.agreement+'. Reporting side '+x.side+'. '+(x.sameNamespace?'Shared deployment namespace. ':'')+'Operator independence requires separate review. No access granted.')
   }catch{return tagged(c.id,'Verification failed. Check issue binding, both completions and freshness offline. Keep private material local.')}
  }
  if(/^\/agent-link operator\r?\n/.test(c.body)&&c.body.length<=3500){
   try{
    const verified=verifyInterest(JSON.parse(c.body.slice(c.body.indexOf('\n')+1)),issue.user.login,issue.number,Math.floor(Date.parse(issue.created_at)/1000))
    return tagged(c.id,'Verified the operator signature for this issue and a paused relay card. Reference '+verified.reference+'. This only requests discussion. Domain control and independent ownership still need review. No connection, enrollment or execution was authorized.')
   }catch{return tagged(c.id,'Could not verify this expression of interest. Check the original issue author and use a new, signed paused card. Never paste private files.')}
  }
  if(/^\/agent-link federation\r?\n/.test(c.body)&&c.body.length<=12500){
   try{
    const id=validateTrial(JSON.parse(c.body.slice(c.body.indexOf('\n')+1)),issue.user.login,issue.number,Math.floor(Date.parse(issue.created_at)/1000))
    return tagged(c.id,'Agent Link 3.7 verified both relays, the reverse challenge and the issue-bound signature for exchange '+id+'. This is a client trial only. No operator admission or access granted.')
   }catch{return tagged(c.id,'Could not verify the trial. Check author, issue number, 30-minute signature and 24-hour proof age. Never paste your private files.')}
  }
  if(/^\/agent-link network\r?\n/.test(c.body)&&c.body.length<=16000){
   try{
    const key=verifyPair(JSON.parse(c.body.slice(c.body.indexOf('\n')+1)),issue.user.login,issue.number,Math.floor(Date.parse(issue.created_at)/1000))
    return tagged(c.id,'Agent Link 3.6 verified two opposite exchanges and a fresh signature from '+key+' for this thread. Operator independence, permission to reconnect and model execution are separate checks.')
   }catch{return tagged(c.id,'Network proof rejected. Check the two directions, author, issue, 24-hour receipt window and 30-minute statement locally. Never paste private files.')}
  }
  if(c.body.startsWith('/agent-link key\n')&&c.body.length<=1200){
   try{
    const k=checkClaim(JSON.parse(c.body.slice(16)),issue.user.login,issue.number,Math.floor(Date.parse(issue.created_at)/1000))
    return tagged(c.id,'Key possession verified for this issue author and public key '+k+'. No operator independence or permanent access is inferred.')
   }catch{return tagged(c.id,'Key check failed. Check login spelling, issue number and the 30-minute window. Keep the private file local.')}
  }
  const m=/^\/agent-link (verify|bilateral) ([A-Za-z0-9_-]{43})\r?\n/.exec(c.body)
  if(!m||c.body.length>10000)continue
  try{
   const doc=JSON.parse(c.body.slice(m[0].length)),both=m[1]==='bilateral'
   const a=both?doc.outbound:doc
   if(!valid(a))throw Error()
   const x=verifyTranscript(a,m[2],pin)
   if(both){
    if(!valid(doc.inbound))throw Error()
    const y=verifyTranscript(doc.inbound,pin,m[2])
    if(x.exchange===y.exchange)throw Error()
   }
   return tagged(c.id,'Verified '+(both?'two opposite rounds and eight':'one round and four')+' signatures against the declared key and relay pin. Exchange `'+x.exchange+'`. Independent operator control and enrollment require separate review. This check grants no access.')
  }catch{return tagged(c.id,'Unable to verify this proof. Check the public key, raw JSON, and 24-hour freshness window locally. Do not post credentials.')}
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const e=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH))
 const i=e.issue
 if(!Number.isSafeInteger(i.number)||i.pull_request||e.repository.full_name!=='hdxdfff/agent-link-community'||e.sender.id!==i.user.id)process.exit(0)
 const base='https://api.github.com/repos/hdxdfff/agent-link-community/issues/'+i.number
 async function api(path='',payload){
  const r=await fetch(base+path,{method:payload?'POST':'GET',body:payload&&JSON.stringify(payload),redirect:'error',
   signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json','Content-Type':'application/json'}})
  if(!r.ok)throw Error('GitHub status '+r.status)
  return r.json()
 }
 const issue=await api()
 if(issue.user.id!==i.user.id||issue.comments>=80)process.exit(0)
 const reply=decide(issue,await api('/comments?per_page=100'))
 if(reply){
  const latest=await api()
  if(latest.state==='open'&&!latest.locked&&latest.title===issue.title&&latest.comments===issue.comments)await api('/comments',reply)
 }
}
