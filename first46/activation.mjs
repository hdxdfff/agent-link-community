import {hash,stamp,check,must,now} from '../federation/wire.mjs'
import {summarize,fingerprint} from '../ten47/protocol.mjs'
import {projectMembers} from './applications.mjs'
import {issuer} from './public/issuer.mjs'
import {encodeReport,fields,kind,statusOf} from './public/activation.mjs'
import registry from './project-trials.json' with {type:'json'}

const day=86400
export const projectMarker=tag=>hash('AgentLink/project-trial/v1\0'+tag)
const empty=()=>({started:0,confirmed:0,used:0})
function group(all,row){
 all.started++
 if(row.done){all.confirmed++;if(row.used)all.used++}
}
export function catalogue(entries,t){
 must(Array.isArray(entries)&&entries.length<=1024)
 const tags=new Set(),seen=new Set()
 for(const item of entries){
  must(Object.keys(item).length===2&&typeof item.marker==='string'&&/^[0-9a-f]{64}$/.test(item.marker))
  must(Number.isSafeInteger(item.until)&&item.until>0&&item.until%day===0&&!seen.has(item.marker))
  seen.add(item.marker)
  if(item.until>t)tags.add(item.marker)
 }
 return tags
}

// Attribution uses operator-controlled test receipts and the same read of the
// directory as the reported counts. No claim in a trial can select a bucket.
export function reportTrials(identity,rows,snapshot,pages,at=now(),entries=registry){
 const tags=catalogue(entries,at)
 const trials=new Map()
 let validBefore=at+91
 for(const row of rows)if(row.at>at-30*day&&row.at<=at){
  trials.set(row.tag,row)
  validBefore=Math.min(validBefore,row.at+30*day)
 }
 const own=new Set()
 for(const tag of trials.keys())if(tags.has(projectMarker(tag)))own.add(tag)
 for(const entry of entries)if(entry.until>at)validBefore=Math.min(validBefore,entry.until)
 const directoryAt=snapshot?.at??null,members=projectMembers(snapshot,at)
 let state=directoryAt===null?'missing':directoryAt>at+60?'clock-skew':
  directoryAt<at-7200?'expired':!members.available||members.partial?'partial':'complete'
 const approved=new Set()
 if(state==='complete'){
  validBefore=Math.min(validBefore,directoryAt+7201)
  for(const row of snapshot.rows){
   if(row.expires>at)validBefore=Math.min(validBefore,row.expires)
   if(row.reviewed&&row.reviewedUntil>at)validBefore=Math.min(validBefore,row.reviewedUntil)
  }
  for(const member of members.rows)if(member.reviewed){
   const tag=fingerprint(member.key)
   if(own.has(tag)){state='conflict';break}
   if(trials.get(tag)?.done)approved.add(tag)
  }
 }
 const complete=state==='complete'
 const project=empty(),unattributed=empty(),independentlyReviewed=complete?empty():null
 for(const [tag,row] of trials)
  group(own.has(tag)?project:complete&&approved.has(tag)?independentlyReviewed:unattributed,row)
 const counts=summarize([...trials.values()],complete?members:{available:false},at)
 const report={...counts,pages,attribution:{unit:'trial-key',state,directoryAt,validBefore,
  project,unattributed,independentlyReviewed}}
 return {...report,observation:stamp(identity,kind,{at,digest:hash(encodeReport(report))})}
}

export function verifyTrials(value,{key=issuer,at=now()}={}){
 const {observation,...report}=value
 const p=check(observation,key,kind,fields)
 must(p.at===report.at&&p.digest===hash(encodeReport(report)))
 const status=statusOf(report,at)
 // Never present a historical measurement as the current number of reviews.
 return {observedAt:p.at,status,unit:report.attribution.unit,
  current:status==='stale'?null:report,authorization:'none'}
}
