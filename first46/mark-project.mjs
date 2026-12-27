// Local maintainer tool. An authentic service receipt alone cannot establish
// who controlled that trial. Supply only documented project-generated runs.
import {verifyReceipt,verifyService} from '../first52/first-link.mjs'
import {read} from '../pilot/read.mjs'
import {must} from '../federation/wire.mjs'
import {fingerprint} from '../ten47/protocol.mjs'
import {projectMarker} from './activation.mjs'

try{
 const [mode,...files]=process.argv.slice(2)
 must(mode==='--project-fixtures'&&files.length>0&&files.length<=1024)
 const markers=new Map()
 for(const path of files){
  const value=read(path)
  const service=Object.hasOwn(value,'input')
  if(service)verifyService(value)
  else verifyReceipt(value)
  const proof=service?value.input.proof:value
  const marker=projectMarker(fingerprint(proof.q.p.key))
  // A service may first record the proof for up to a day after completion.
  // Retire each commitment after that period and the 30-day cohort window.
  const until=(Math.floor(proof.done.p.at/86400)+32)*86400
  markers.set(marker,Math.max(until,markers.get(marker)??0))
 }
 console.log(JSON.stringify([...markers.keys()].sort().map(marker=>({marker,until:markers.get(marker)})),null,2))
}catch{
 console.error('Rejected. Use only your own signed trial receipts: node first46/mark-project.mjs --project-fixtures FILE ...')
 process.exitCode=1
}
