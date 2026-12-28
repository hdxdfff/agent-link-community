// Offline only. Human review must establish project ownership independently.
import {verifyReceipt,verifyService} from '../first52/first-link.mjs'
import {must,now} from '../federation/wire.mjs'
import {fingerprint} from '../ten47/protocol.mjs'
import {catalogue,projectMarker} from './activation.mjs'

const day=86400
const sorted=m=>[...m.keys()].sort().map(marker=>({marker,until:m.get(marker)}))

export function commitments(records,at=now()){
 const tags=new Map()
 let count=0
 for(const value of records){
  must(++count<=1024)
  const service=Object.hasOwn(value,'input')
  if(service)verifyService(value)
  else verifyReceipt(value)
  const proof=service?value.input.proof:value
  const completed=proof.done.p.at
  must(completed>0&&completed<=at+60)
  const marker=projectMarker(fingerprint(proof.q.p.key))
  // The service may first record a proof up to one day after completion.
  // Round up the end of that period plus the 30-day cohort window to UTC.
  const until=(Math.floor(completed/day)+32)*day
  tags.set(marker,Math.max(until,tags.get(marker)??0))
 }
 must(count>0)
 return sorted(tags)
}

export function prepare(registry,records,at=now()){
 const current=catalogue(registry,at)
 const existing=new Map(registry.filter(e=>current.has(e.marker)).map(e=>[e.marker,e.until]))
 const batch=commitments(records,at)
 let added=0,extended=0
 for(const {marker,until} of batch){
  must(until>at)
  const prior=existing.get(marker)
  if(!prior)added++
  else if(prior<until)extended++
  existing.set(marker,Math.max(prior??0,until))
 }
 const result=sorted(existing)
 catalogue(result,at)
 const retired=registry.length-current.size
 return {result,summary:{submittedKeys:batch.length,added,extended,retired,active:result.length,
  pending:added+extended+retired>0}}
}
