import {signed,need,now,raw} from './wire.mjs'
import {verifyRecord} from './client.mjs'

const signer='qHtzyzJUH_HYqAC1KDdNapI21MmJ7YqRtjyKoZgyNAs'
const period=3600
const tolerance=120
const count=169

/** Authenticate the record and its available transcripts before assessing the clock.
 * The signer attests historical counts. It only retains the newest transcripts and
 * last model exchange. A valid signature is never a verdict about timeliness.
 */
export function inspectStudy(result,{live=false}={}){
 const p=signed(result,signer)
 need(p.op==='study'&&p.node===signer&&Number.isSafeInteger(p.time)&&(!live||Math.abs(p.time-now())<120))
 const d=JSON.parse(p.data)
 need(d.mode==='maintainer-controlled'&&d.periodSeconds===period&&d.planned===count+1&&d.start===1797688942)
 need(p.time>=d.start&&Array.isArray(d.nodes)&&d.nodes.length===3)
 const keys=d.nodes.map(n=>n.node)
 const identities=[...keys,...d.nodes.map(n=>n.owner)]
 need(new Set(identities).size===6)
 for(const key of identities)raw(key,32)
 const [initial,...series]=d.samples
 need(initial.index===0&&!initial.ok&&initial.error===422&&d.correction?.ok&&d.correction.confirmed===3)
 need(series.length<=count&&d.missed===0&&d.failed===1&&d.passed===series.length)
 need(series.length>=Math.min(count,Math.floor((p.time-d.start-tolerance)/period)))
 const anomalies=[]
 for(const [i,x] of series.entries()){
  need(x.index===i+1&&x.ok===true&&x.sent===3&&x.confirmed===3&&x.model===(x.index%12===0))
  need(Number.isSafeInteger(x.at)&&x.at<=p.time&&x.at>(d.samples[i].at))
  const due=d.start+x.index*period
  const offsetSeconds=x.at-due
  if(Math.abs(offsetSeconds)>tolerance)anomalies.push({index:x.index,due,at:x.at,offsetSeconds})
 }
 const checkProof=(proof,sample)=>{
  need(proof.length===3&&new Set(proof.map(t=>verifyRecord(t))).size===3)
  need(new Set(proof.map(t=>t.request.p.node)).size===3)
  for(const t of proof){
   const q=t.request.p,i=keys.indexOf(q.node)
   need(i>=0&&keys[(i+(sample.index%2===0?1:2))%3]===q.peer)
   need(q.service===(sample.model?'incident':'checksum'))
   const times=[t.request,t.response,t.ack,t.receipt].map(a=>a.p.time)
   need(times.every(time=>Number.isSafeInteger(time)&&time>=sample.at-2&&time<=sample.at+120))
  }
 }
 const latest=series.at(-1)||d.correction
 checkProof(d.latest,latest)
 if(d.lastModel)checkProof(d.lastModel,series.filter(x=>x.model).at(-1)||d.correction)
 const complete=!!d.end&&series.length===count&&series.at(-1).at-series[0].at>=168*period
 need(!d.end||complete)
 return {mode:d.mode,asOf:new Date(p.time*1000).toISOString(),
  passed:d.passed,failed:d.failed,missed:d.missed,correction:d.correction.confirmed,
  postRepairSamples:series.length,planned:count,latestIndex:latest.index,latestExchanges:3,
  toleranceSeconds:tolerance,anomalies,strict:anomalies.length?'failed':complete?'passed':'observing'}
}
