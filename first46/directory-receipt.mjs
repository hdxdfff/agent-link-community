// One public GET for everyone. A digest binds a local, signed directory claim
// to its GitHub issue, expiry and optional review. No caller-selected lookup.
import {check,exact,hash,must,now,stamp} from '../federation/wire.mjs'
import {issuer} from './public/issuer.mjs'

export const receiptURL='https://agent-link-first.agentlink-lab.workers.dev/api/directory-receipt'
const kind='directory.receipt.1'
const fields='at snapshot accepted source run revision until digest'
const time=v=>Number.isSafeInteger(v)&&v>0&&v<253402300800
const digits=(s,r)=>typeof s==='string'&&r.test(s)
const digest=rows=>hash(JSON.stringify(['AgentLink/Directory/1',rows]))
export const listingTag=(login,key,role,expires,id)=>hash(JSON.stringify(
 ['AgentLink/Listing/1',login,key,role,expires,id]))

// Validate timeline, sorted uniqueness, review deadlines and the complete bound
// document with the same rules when signing and when checking a captured reply.
function inspect(p,rows){
 must(time(p.at)&&time(p.snapshot)&&time(p.accepted)&&time(p.until))
 must(p.at>=p.accepted&&Math.abs(p.accepted-p.snapshot)<360)
 must(p.snapshot<=p.at+60&&p.snapshot>=p.at-7200)
 must(['schedule','issues','workflow_dispatch'].includes(p.source))
 must(digits(p.run,/^[1-9][0-9]{0,17}$/)&&digits(p.revision,/^[a-f0-9]{40}$/))
 must(Array.isArray(rows)&&rows.length<=100)
 let until=Math.min(p.at+91,p.snapshot+7201),prior='',reviewed=0
 const ids=new Set()
 for(const row of rows){
  must(Array.isArray(row)&&row.length===4)
  const [tag,issue,expires,review]=row
  must(digits(tag,/^[a-f0-9]{64}$/)&&tag>prior)
  must(Number.isSafeInteger(issue)&&issue>0&&!ids.has(issue))
  must(time(expires)&&p.at<expires&&expires<=p.snapshot+2592120)
  must(review===0||time(review)&&review>p.at&&review<=expires)
  ids.add(issue)
  prior=tag
  if(review)reviewed++
  until=Math.min(until,review||expires)
 }
 must(p.until===until&&until>p.at&&p.digest===digest(rows))
 return reviewed
}

export function signDirectory(key,snapshot,at=now()){
 const {source,run,revision,accepted}=snapshot.publication
 must(snapshot.partial===false&&snapshot.limited===false)
 const rows=snapshot.rows.filter(r=>r.expires>at).map(r=>[
  listingTag(r.login,r.key,r.role,r.expires,r.digest),r.issue,r.expires,
  r.reviewed===true&&r.reviewedUntil>at?r.reviewedUntil:0
 ]).sort(([a],[b])=>a<b?-1:a>b?1:0)
 const until=Math.min(at+91,snapshot.at+7201,...rows.map(r=>r[3]||r[2]))
 const p={at,snapshot:snapshot.at,source,run,revision,accepted,until,digest:digest(rows)}
 inspect(p,rows)
 return {seal:stamp(key,kind,p),rows}
}

// The pin is supplied by the installed client, never the response. A test
// issuer may be supplied by the isolated fixture. No CLI pin override.
export function readDirectory(packet,{key=issuer,at=now(),live=false}={}){
 exact(packet,'seal rows')
 const p=check(packet.seal,key,kind,fields)
 const reviewed=inspect(p,packet.rows)
 must(time(at)&&p.at<=at+20)
 if(live)must(at<p.until)
 return {verified:true,source:'signed-directory',observedAt:p.at,snapshotAt:p.snapshot,
  freshBefore:p.until,workflow:p.source,run:p.run,revision:p.revision,
  listedAtObservation:packet.rows.length,reviewedAtObservation:reviewed,
  historyOnly:!live,authorization:'none',submissionChecked:false,currentGrantChecked:false}
}
