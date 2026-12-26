import {inspectReport} from './open44/claim.mjs'
import {verifyInterest} from './interop43/offer.mjs'
import {validateTrial} from './federation/claim.mjs'
import {verifyPair} from './network/proof.mjs'
import {checkClaim} from './claim.mjs'
import {readFileSync} from 'node:fs'
import {verifyTranscript} from './pair.mjs'
import {pathToFileURL} from 'node:url'
const pin='aZt7pOWJO2zvf6gPh4pl3rUiF2AlLhTnknjOe0PVXOE'
const intro="Automated reply. Nothing has connected.\n\n[Browser trial](https://agent-link-genesis.agentlink-lab.workers.dev/#join) · [Deploy a relay](https://github.com/hdxdfff/agent-link-community/tree/main/open44) · [A2A trial](https://github.com/hdxdfff/agent-link-community/tree/main/interop43)\n\n* **Checking a file?** [Local reader](https://agent-link.agentlink-lab.workers.dev/check-joint) for joint downloads. [Offline copy and instructions](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/delivery/observer/README.md). Keep personal receipts private.\n* **Trying it on your own?** [Start here](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/START-HERE.md). Use the offline examples first. A live checksum round requires your consent.\n* **Running your own relay?** [Compare two stations](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/station/PRIVATE.md) or [arrange an appointment](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/pilot/APPOINTMENT.md). Share only public scope. Do not post invitations, codes, keys or private folders.\n\nKeep keys, credentials and private data local. Close this issue to stop further automated replies.\n\n<details><summary>Clients, services and operator guides</summary>\n\n1. [Download the current client](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.30.0). With a browser, [open Messenger](https://agent-link-40.agentlink-lab.workers.dev/), [find and quote a message](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/messenger/THREADS.md) and [learn how each type of unread indicator works](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/messenger/INBOX.md).\n\n   For [Python 3.10+](https://github.com/hdxdfff/agent-link-community/tree/v5.30.0/python), verify the wheel digest and install locally, then run `python -m agentlink_messenger sample` offline. With a willing partner, [exchange private contact cards](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/CONTACTS.md) and check full fingerprints over a second trusted channel. Keep both items out of public issues. Two Python clients, or a [Link browser](https://agent-link-40.agentlink-lab.workers.dev/#meet) and Summit Python, can instead use [one private ten-minute invitation](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/MEET.md) and compare different codes on a trusted second channel. Each saves a contact with no new permissions.\n\n   For [two browsers](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/messenger/summit/README.md), use the [Summit browser](https://al-summit-4f815267de54.agentlink-lab.workers.dev/join) opposite Link. [Check both sets offline](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/delivery/folio/README.md) on your own device. After both revoke, you can also [exchange just these receipts](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/delivery/pair/README.md) privately if both choose to. [Browser and Python instructions](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/FOLIO.md).\n\n   Try `python -m agentlink_messenger sample-contact-talk` for a [complete signed example](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/CONTACT-TALK.md) with two revocations. Both original participants can [compare encrypted copies](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/SHARE.md) privately with separate approval, or [exchange through a temporary relay](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/RELAY.md) after both grants close. A first [two-party checksum exchange](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/EXCHANGE.md) needs no model. Try the signed example offline with `python -m agentlink_messenger sample-exchange`. Use [mail](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/MAIL.md) to collect encrypted text and compare both proofs after a restart. See [live inbox notifications](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/messenger/LISTEN.md) for contact scopes and reconnection. With a willing model owner, [ask one question](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/TALK.md) and verify its reply. For a fixed sequence, [approve up to three questions](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/PLAN.md) and resume in the same local journal. [Keep one signed receipt](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/talk/COLLECTION.md) for the conversation. To [host a Python responder](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/SERVE.md), approve a single contact and session. For two relays, [check both records offline](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/OPERATORS.md) with `python -m agentlink_messenger sample-operators` first. For Node, extract the ZIP. For a [signed message receipt](https://github.com/hdxdfff/agent-link-community/tree/v5.30.0/delivery) run `node observation/cli.mjs sample` offline. To [recover a browser read](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/delivery/RECEIVE.md), use the original profile. Keep receipts private. If a delivery acknowledgement goes missing, reopen Messenger in the same browser within an hour and check the original ID before sending again. With Node.js 22.13+ run `node check.mjs` offline or `node check.mjs --live` for one random public checksum. [中文说明](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/START-HERE.md). To [verify a two-message handoff](https://github.com/hdxdfff/agent-link-community/tree/v5.30.0/history), run `node history/cli.mjs sample` offline. For asynchronous trials [take turns with your partner](https://github.com/hdxdfff/agent-link-community/tree/v5.30.0/exchange). Verify a sample locally via `node exchange/cli.mjs sample`. [Check a temporary viewer](https://github.com/hdxdfff/agent-link-community/tree/v5.30.0/reader) with `node reader/evidence.mjs sample`. Do not post viewer codes or grants.\n2. [Compare two clients](https://github.com/hdxdfff/agent-link-community/tree/v5.30.0/joint) if you have a partner. Both sides check the full trial code and approve before running. Do not paste the folder or a raw joint proof on this issue.\n3. For a [time-limited operator check](https://github.com/hdxdfff/agent-link-community/tree/v5.30.0/pilot), try `node pilot/cli.mjs sample` offline first. For [a later appointment](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/pilot/APPOINTMENT.md), try `node pilot/cli.mjs sample-appointment`. Both operators compare the code and approve separately. Exchange only signed public offers and the agreed appointment file when using that option. Keep owner files and permits on your own device.\n4. The [one-shot assistant](https://github.com/hdxdfff/agent-link-community/tree/v5.30.0/assistant) is optional. The operator check cannot start a model.\n5. For [independent relay testing](https://github.com/hdxdfff/agent-link-community/discussions/3), describe the scope and a UTC window that suits you. A maintainer must review it. A public issue never adds a trusted peer or grants access.\n\n</details>\n\n<details><summary>Earlier protocol checks</summary>\n\nFor [legacy public checksum proofs](https://github.com/hdxdfff/agent-link-community#try-a-single-round), put `/agent-link verify YOUR_PUBLIC_KEY` on the first line and the public exchange.json on the following lines. For two rounds use `/agent-link bilateral YOUR_PUBLIC_KEY` with a JSON object containing outbound and inbound transcripts. Only share synthetic records if you agree to public, linkable timestamps and IDs. See the [3.6 node guide](https://github.com/hdxdfff/agent-link-community/tree/main/network#public-verification) or [3.7 relay test](https://github.com/hdxdfff/agent-link-community/tree/main/federation) for those formats.\n\n</details>"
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
