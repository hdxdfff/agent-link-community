// A repeat of one download cannot demonstrate observation by the other side.
// The relay queries are observer-specific. Match the four signed commitments.
import {need, verifyArchive, compact, bounds} from './check.mjs'

function commitments(s){
 const file=compact(s.replace(/\r?\n$/,''),bounds.archive)
 const state=compact(file.receipt.p.body).state
 return ['link','summit','linkMatch','summitMatch'].map(k=>{
  const {p,sig}=state[k]
  return JSON.stringify([Object.entries(p).sort(([a],[b])=>a<b?-1:a>b?1:0),sig])
 })
}

export async function matchArchives(first,second,pins,expected){
 need(typeof expected==='string'&&/^[0-9a-f]{64}$/.test(expected),'code')
 const a=await verifyArchive(first,pins)
 need(a.code===expected,'code')
 const b=await verifyArchive(second,pins)
 need(a.observer!==b.observer,'observer')
 need(b.code===expected&&b.report.digest===a.report.digest&&b.scope===a.scope,'code')
 const right=commitments(second)
 need(commitments(first).every((s,i)=>s===right[i]),'commitment')
 return {offline:true,complete:true,entries:a.report.entries.length,matched:a.report.matched,
  digest:a.report.digest,code:expected,expectedCompared:true,observers:2,
  checksPerFile:a.signatures,confirmations:2,observedAt:{[a.observer]:a.at,[b.observer]:b.at},
  operatorsVerified:false,executionConfirmed:false,liveGrantChecked:false}
}
