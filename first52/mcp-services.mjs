// Review owner-selected desktop exports offline. A valid receipt only describes
// signed history. Neither a second device key nor a second direction identifies
// a second operator. No paths, keys, codes, signed strings or text leave here.
import {hash,must,now} from '../federation/wire.mjs'
import {readEvidence} from './mcp-closed.mjs'
import {checkedRequest} from './mcp-request.mjs'

const line=/^[0-9a-f]{64}$/
function originalCodes(file){
 const raw=readEvidence(file,64*66+3,true)
 const text=new TextDecoder('utf-8',{fatal:true}).decode(raw)
 const codes=text.replace(/\r?\n$/,'').split(/\r?\n/)
 must(codes.length>=1&&codes.length<=64&&codes.every(s=>line.test(s)))
 must(new Set(codes).size===codes.length)
 return codes
}
function add(index,key,value){
 if(!index.has(key))index.set(key,new Set())
 index.get(key).add(value)
}
const counts=()=>({accepted:0,disputed:0,cancellationSeen:0,conflicting:0})

export function serviceEvidence(source,paths,expected){
 must(Array.isArray(paths)&&paths.length>=1&&paths.length<=96)
 const codes=originalCodes(source),clock=now()
 must(codes.length<=paths.length)
 const batches=new Map(codes.map(code=>[code,new Map()]))
 const keys=new Set(),signed=new Set(),byJob=new Map(),byOffer=new Map()
 const limits=new Map(),issuers=new Map(),series=[]
 for(const path of paths){
  const e=checkedRequest(path,clock)
  const group=batches.get(e.code)
  must(group)
  keys.add(e.caller)
  keys.add(e.provider)
  must(keys.size===2)
  for(const id of e.ids)signed.add(id)
  group.set(e.ids.join(','),e)
  add(byJob,e.job,e.code)
  add(byOffer,e.service,e.job)
  add(issuers,e.service,e.provider)
  if(e.limit!==null)limits.set(e.service,e.limit)
  series.push(e.ids)
 }
 for(const group of batches.values())must(group.size)
 // The generated client settings must not follow a replaced approval or
 // alternate signed outcome on restart, even when the job code still matches.
 const pin=hash(JSON.stringify(['AgentLink/ServiceHistory/1',codes,series]))
 if(expected!==undefined)must(typeof expected==='string'&&line.test(expected)&&pin===expected)
 const first=batches.get(codes[0]).values().next().value.caller
 const forward=counts(),reverse=counts()
 let distinctRecords=0
 for(const group of batches.values()){
  distinctRecords+=group.size
  const r=group.values().next().value
  const d=r.caller===first?forward:reverse
  if(group.size>1)d.conflicting++
  else if(r.outcome==='caller_accepted')d.accepted++
  else if(r.outcome==='caller_disputed')d.disputed++
  else {must(r.outcome==='provider_saw_stop');d.cancellationSeen++}
 }
 const reusedJobs=[...byJob.values()].filter(set=>set.size>1).length
 const grantConflicts=[...byOffer].filter(([k,set])=>issuers.get(k).size>1||
  (limits.has(k)&&set.size>limits.get(k))).length
 const review=!!(forward.conflicting+reverse.conflicting+reusedJobs+grantConflicts+
  forward.disputed+reverse.disputed)
 const both=forward.accepted>0&&reverse.accepted>0
 const outcome=review?'review_required':both?'accepted_both_ways':
  forward.accepted+reverse.accepted>0?'accepted_one_way':'none_accepted'
 const result=Object.freeze({scope:'desktop-services',state:review?'review_required':'verified',
  outcome,verified:!review,signaturesVerified:true,signatures:signed.size,codeMatched:true,
  selectedFiles:paths.length,distinctRecords,duplicates:paths.length-distinctRecords,
  requests:batches.size,firstCaller:Object.freeze(forward),otherCaller:Object.freeze(reverse),
  reusedJobs,grantConflicts,acceptedBothWays:review?null:both,
  historyOnly:true,authorization:'none',inferenceChecked:false,independentOperators:null,
  currentRelationship:null,executionStopped:null,costStopped:null})
 return Object.freeze({pin,check:()=>result})
}
