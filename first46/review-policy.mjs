// Publisher-only policy. It can remove or shorten an existing manual decision.
// There is deliberately no inference of independence from a key, login or trial.
import {directory,readClaim,validateReview,title} from './directory.mjs'
import {listingTag,readDirectory} from './directory-receipt.mjs'
import {catalogue,projectMarker} from './activation.mjs'
import {fingerprint} from '../ten47/protocol.mjs'
import {must} from '../federation/wire.mjs'
import {directoryBody} from './freshness.mjs'

const repository='https://api.github.com/repos/hdxdfff/agent-link-community'

export function readDecisions(text){
 must(typeof text==='string'&&text.length<=256*1024)
 const records=readClaim(text)
 must(Array.isArray(records)&&records.length<=1024)
 return records.map(validateReview)
}

// Partial input is reported as incomplete rather than a verified zero.
// Keep disjoint, eligible entries when only a single review is in dispute.
export function reviewedSnapshot(issues,decisions,registry,at,partial){
 must(Array.isArray(issues)&&issues.length<=500&&typeof partial==='boolean')
 const limited=issues.length>100
 const ids=new Set(),accepted=[]
 let reviews=[],project=new Set()
 try{
  reviews=readDecisions(decisions)
  project=catalogue(registry,at)
 }catch{partial=true}
 for(const issue of issues.slice(0,100)){
  if(issue?.repository_url!==repository||issue.title!==title||typeof issue.locked!=='boolean'||
    !Number.isSafeInteger(issue.number)||issue.number<1||ids.has(issue.number)){
   partial=true
   continue
  }
  ids.add(issue.number)
  if(!issue.pull_request)accepted.push(issue)
 }
 const result=directory(accepted,partial||limited?[]:reviews,at)
 for(const row of result.rows){
  if(row.reviewed&&project.has(projectMarker(fingerprint(row.key)))){
   row.reviewed=false
   delete row.reviewedUntil
  }
 }
 result.verified=result.rows.filter(r=>r.reviewed).length
 return directoryBody({at,partial,...result,limited})
}

// Emit counts only after exact row comparison. The signature covers a digest
// over the entire ordered list, including issue numbers and both deadlines.
export function compareReviews(snapshot,packet,at,key){
 const meta=readDirectory(packet,{at,live:true,key})
 directoryBody(snapshot)
 must(snapshot.at===at)
 const available=!snapshot.partial&&!snapshot.limited
 const rows=snapshot.rows.map(r=>[listingTag(r.login,r.key,r.role,r.expires,r.digest),
  r.issue,r.expires,r.reviewed?r.reviewedUntil:0]).sort(([a],[b])=>a<b?-1:a>b?1:0)
 const match=available&&JSON.stringify(rows)===JSON.stringify(packet.rows)
 return {state:!available?'incomplete':match?'matched':'different',observedAt:at,
  snapshotAt:meta.snapshotAt,checkedBefore:meta.freshBefore,run:meta.run,revision:meta.revision,
  listed:match?rows.length:null,reviewed:match?snapshot.verified:null,
  unreviewed:match?rows.length-snapshot.verified:null,authorization:'none'}
}
