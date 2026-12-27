// Time and aggregate evidence only. Never reclassify public applications.
// The real issuer is pinned outside each signed envelope.
import {stamp,check,now,must,exact,raw} from '../federation/wire.mjs'
import {projectMembers} from './applications.mjs'
import {roles} from './directory.mjs'
import {issuer} from './public/issuer.mjs'

const workflow='https://github.com/hdxdfff/agent-link-community/actions/runs/'
const stampKind='directory.observation.1'
const fields='at snapshot accepted previous scheduled source run revision partial listed verified validUntil'
const realEvents=['issues','workflow_dispatch','schedule']
const run=v=>typeof v==='string'&&/^[1-9][0-9]{0,17}$/.test(v)
const sha=v=>typeof v==='string'&&/^[0-9a-f]{40}$/.test(v)
const time=n=>Number.isSafeInteger(n)&&n>=0&&n<8640000000000

// Called after the repository, workflow, branch, event, audience, token time
// window and signature have been checked. No raw token or user data survives.
export function publicRun(payload){
 must(realEvents.includes(payload.event_name))
 return {source:payload.event_name,run:run(payload.run_id)?payload.run_id:'',
  revision:sha(payload.sha)?payload.sha:''}
}

// The worker retains only the fields defined by the opt-in directory. A
// repository authentication claim is not a substitute for a well-formed row.
export function directoryBody(snap){
 exact(snap,'at rows verified goal partial limited')
 must(Array.isArray(snap.rows)&&snap.rows.length<=100&&snap.goal===10)
 must(typeof snap.partial==='boolean'&&typeof snap.limited==='boolean'&&time(snap.at)&&snap.at>0)
 const names=new Set(),issues=new Set(),keys=new Set(),ids=new Set()
 for(const r of snap.rows){
  exact(r,'login issue role key expires digest reviewed'+(r.reviewed===true?' reviewedUntil':''))
  must(typeof r.login==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}$/.test(r.login)&&r.login.toLowerCase()!=='hdxdfff')
  must(Number.isSafeInteger(r.issue)&&r.issue>0&&roles.includes(r.role))
  must(typeof r.digest==='string'&&/^[0-9a-f]{64}$/.test(r.digest))
  raw(r.key)
  must(time(r.expires)&&r.expires>snap.at&&r.expires<=snap.at+30*86400+120)
  must(typeof r.reviewed==='boolean')
  if(r.reviewed)must(time(r.reviewedUntil)&&r.reviewedUntil>snap.at&&r.reviewedUntil<=r.expires)
  for(const [set,value] of [[names,r.login.toLowerCase()],[issues,r.issue],[keys,r.key],[ids,r.digest]]){
   must(!set.has(value))
   set.add(value)
  }
 }
 must(snap.verified===snap.rows.filter(r=>r.reviewed).length)
 return snap
}

// The caller persists this with the new snapshot in the same transaction.
// No separate timing write, background job, privilege or scheduled trigger.
export function publication(last,snapshot,origin,t=now()){
 must(time(t)&&t>0&&time(snapshot.at)&&snapshot.at>0&&Math.abs(snapshot.at-t)<360)
 must(!last||last.at<snapshot.at,409)
 const meta={source:origin.source,run:origin.run,revision:origin.revision,
  accepted:t,previous:last?.at??0,
  scheduled:origin.source==='schedule'?snapshot.at:last?.publication?.scheduled??0}
 return {...snapshot,publication:meta}
}

// A response expires at the next known listing/review boundary even when the
// relay snapshot and the observation would otherwise both still be fresh.
export function observation(key,snapshot,t=now()){
 const m=projectMembers(snapshot,t)
 const s=snapshot?.at??0
 const p=snapshot?.publication
 const partial=snapshot?.partial===false&&snapshot?.limited===false?0:1
 const visible=m.available&&!partial&&s<=t+60
 let validUntil=0
 if(visible){
  validUntil=s+7201
  for(const row of snapshot.rows){
   if(time(row.expires)&&row.expires>t){
    validUntil=Math.min(validUntil,row.expires)
    if(row.reviewed===true&&time(row.reviewedUntil)&&row.reviewedUntil>t)
     validUntil=Math.min(validUntil,row.reviewedUntil)
   }
  }
 }
 return stamp(key,stampKind,{at:t,snapshot:s,accepted:p?.accepted??0,
  previous:p?.previous??0,scheduled:p?.scheduled??0,source:p?.source??(s?'legacy':'missing'),
  run:p?.run??'',revision:p?.revision??'',partial,listed:visible?m.rows.length:-1,
  verified:visible?m.verified:-1,validUntil})
}

export function verifyObservation(record,{key=issuer,at=now()}={}){
 const p=check(record,key,stampKind,fields)
 must([at,p.at,p.snapshot,p.accepted,p.previous,p.scheduled,p.validUntil].every(time))
 must(p.at>0&&at>0&&p.at<=at+20&&p.snapshot<p.at+360)
 must([0,1].includes(p.partial))
 must((p.run===''||run(p.run))&&(p.revision===''||sha(p.revision)))
 if(p.source==='missing'||p.source==='legacy'){
  must((p.source==='missing')===(p.snapshot===0))
  must(!p.accepted&&!p.previous&&!p.scheduled&&!p.run&&!p.revision)
 }else{
  must(realEvents.includes(p.source)&&p.previous<p.snapshot&&p.accepted>0&&p.accepted<=p.at)
  must(Math.abs(p.accepted-p.snapshot)<360&&p.scheduled<=p.snapshot)
  must((p.scheduled===p.snapshot)===(p.source==='schedule'))
 }
 const complete=p.snapshot>0&&!p.partial&&p.at-p.snapshot<=7200&&p.snapshot<=p.at+60
 if(complete){
  must(p.validUntil>p.at&&p.validUntil<=p.snapshot+7201)
  must(Number.isSafeInteger(p.listed)&&Number.isSafeInteger(p.verified)&&
       p.verified>=0&&p.verified<=p.listed&&p.listed<=100)
 }else must(p.listed===-1&&p.verified===-1&&p.validUntil===0)
 const age=at-p.snapshot
 // This is a signed point-in-time observation, never authority to contact a member.
 const status=at-p.at>90?'old-observation':!p.snapshot?'missing':
  age< -60||p.snapshot>p.at+60?'clock-skew':age>7200?'expired':p.partial?'partial':
  at>=p.validUntil?'recheck':age>=6300?'due':'current'
 const visible=['current','due'].includes(status)
 return Object.freeze({status,observedAt:p.at,snapshotAt:p.snapshot||null,
  acceptedAt:p.accepted||null,source:p.source,run:p.run?workflow+p.run:null,revision:p.revision||null,
  lastScheduledSnapshot:p.scheduled||null,
  secondsSinceSnapshot:p.snapshot?age:null,
  snapshotExpiresAt:p.snapshot?p.snapshot+7201:null,
  previousWindowGapSeconds:p.previous?Math.max(0,p.accepted-p.previous-7201):null,
  countsValidBefore:visible?Math.min(p.at+91,p.validUntil):null,
  listed:visible?p.listed:null,reviewed:visible?p.verified:null,authorization:'none'})
}
