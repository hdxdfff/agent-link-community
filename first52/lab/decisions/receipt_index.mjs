// Explicit local comparison only. Keep linkable digests out of the MCP report.
import {createHash} from 'node:crypto'
import {readEvidence} from '../../mcp-closed.mjs'
import {checkedRequest} from '../../mcp-request.mjs'

function requireEvidence(condition){
 if(!condition)throw new Error('No index')
}

function compare(files){
 requireEvidence(files.length===2||files.length===3)
 const [file,...records]=files
 const data=new TextDecoder('utf-8',{fatal:true}).decode(readEvidence(file,69,true))
 const code=data.replace(/\r?\n$/,'')
 requireEvidence(/^[0-9a-f]{64}$/.test(code))
 const now=Math.floor(Date.now()/1000)
 const rows=records.map(name=>checkedRequest(name,now))
 const first=rows[0]
 for(const r of rows)requireEvidence(r.code===code&&r.job===first.job&&r.service===first.service&&
   r.caller===first.caller&&r.provider===first.provider)
 const decisions=Array.from(new Set(rows.map(x=>x.outcome))).sort()
 const ids=Array.from(new Set(rows.flatMap(x=>x.ids))).sort()
 const recordsCount=new Set(rows.map(x=>JSON.stringify(x.ids))).size
 // A stop names the job but does not include a signed call.
 const full=rows.filter(x=>x.outcome!=='provider_saw_stop')
 requireEvidence(full.every(x=>x.ids[1]===first.job))
 const view={profile:'agent-link.references.v1',signed_call_ref:full.length?first.job:null,signed_payload_refs:ids}
 const digest=createHash('sha256').update(JSON.stringify(view),'ascii').digest('hex')
 const multiple=recordsCount>1
 return {profile:view.profile,referenceViewSha256:digest,signedCallIncluded:full.length>0,
   observations:decisions,signaturesVerified:true,signatures:ids.length,distinctRecords:recordsCount,
   codeMatched:true,historyOnly:true,verified:!multiple,state:multiple?'review_required':'verified',
   outcome:multiple?(decisions.length===1?'different_records':'conflict'):first.outcome,
   terminalOrder:null,executionStopped:null,costStopped:null,inferenceChecked:false,
   independentOperators:null,authorization:'none'}
}

try{
 const answer=compare(process.argv.slice(2))
 process.stdout.write(JSON.stringify(answer)+'\n')
}catch{
 process.stderr.write('No index. Provide the saved code file and one or two matching original exports.\n')
 process.exitCode=1
}
