import {must,check,now,verifyProof} from '../federation/wire.mjs'
import pins from '../federation/pins.json' with {type:'json'}
export function network(snapshots,at=now()){
 const nodes=[],seen=new Set()
 const totals={completed:0,controlled:0,unreviewed:0,reviewed:0,models:0,unconfirmed:0}
 for(const [a,b] of [['east','west'],['west','east']]){
  const own=pins[a],peer=pins[b]
  const p=check(snapshots[a],own.relay,'stats','at data')
  must(Number.isSafeInteger(p.at)&&Math.abs(at-p.at)<120)
  const {proof,stats:s,lastError}=JSON.parse(p.data)
  must(s.windowHours===24)
  for(const key of ['originCompleted','maintainer','unreviewed','reviewedExchanges','modelCompleted','originUnconfirmed'])
   must(Number.isSafeInteger(s[key])&&s[key]>=0)
  must(s.originCompleted===s.maintainer+s.unreviewed+s.reviewedExchanges&&s.modelCompleted<=s.originCompleted)
  if(proof){
   const q=verifyProof(proof,own.relay,peer.relay,peer.node,pins.link)
   must(q.key===own.node&&!seen.has(q.id)&&proof.done.p.at<=p.at+60)
   seen.add(q.id)
  }
  nodes.push({name:a,asOf:p.at,error:lastError,proof:proof?.q.p.id??null})
  totals.completed+=s.originCompleted
  totals.controlled+=s.maintainer
  totals.unreviewed+=s.unreviewed
  totals.reviewed+=s.reviewedExchanges
  totals.models+=s.modelCompleted
  totals.unconfirmed+=s.originUnconfirmed
 }
 return {scope:'east-west only, origin counted once, rolling 24h',nodes,totals,
  independentOperators:null,independentBidirectionalPairs:null}
}
export async function measure(env){
 const entries=await Promise.all(['east','west'].map(async name=>{
  const r=await env[name.toUpperCase()].fetch(pins[name].url+'/v1/stats',{redirect:'manual',signal:AbortSignal.timeout(8000)})
  must(r.ok)
  const s=await r.text()
  must(s.length<16000)
  return [name,JSON.parse(s)]
 }))
 const snapshots=Object.fromEntries(entries)
 return {report:network(snapshots),snapshots}
}
