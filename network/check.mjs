import {readFileSync} from 'node:fs'
import {signed,need,now} from './wire.mjs'
import {verifyRecord,origin} from './client.mjs'

const signer='qHtzyzJUH_HYqAC1KDdNapI21MmJ7YqRtjyKoZgyNAs'
const file=process.argv[2]
const result=file?JSON.parse(readFileSync(file)):await fetch(origin+'/v1/study',{
 redirect:'error',signal:AbortSignal.timeout(20000)
}).then(r=>{need(r.ok);return r.json()})
const p=signed(result,signer)
need(p.op==='study'&&p.node===signer&&(file||Math.abs(p.time-now())<120))
const d=JSON.parse(p.data)
need(d.mode==='maintainer-controlled'&&d.periodSeconds===3600&&d.planned===170&&d.start===1797688942)
const keys=d.nodes.map(n=>n.node)
need(new Set([...keys,...d.nodes.map(n=>n.owner)]).size===6)
const [initial,...series]=d.samples
need(initial.index===0&&!initial.ok&&initial.error===422&&d.correction?.ok&&d.correction.confirmed===3)
function checkProof(proof,sample){
 need(proof.length===3&&new Set(proof.map(t=>verifyRecord(t))).size===3)
 need(new Set(proof.map(t=>t.request.p.node)).size===3)
 for(const t of proof){
  const q=t.request.p,i=keys.indexOf(q.node)
  need(i>=0&&keys[(i+(sample.index%2===0?1:2))%3]===q.peer)
  need(q.service===(sample.model?'incident':'checksum'))
  need(q.time>=sample.at-2&&q.time<=sample.at+120&&t.receipt.p.time<=sample.at+120)
 }
}
const latest=series.at(-1)||d.correction
const complete=!!d.end&&series.length===169&&series.at(-1).at-series[0].at>=168*3600
console.log(JSON.stringify({mode:d.mode,asOf:new Date(p.time*1000),passed:d.passed,failed:d.failed,
 missed:d.missed,correction:d.correction.confirmed,postRepairSamples:series.length,planned:169}))
need(d.missed===0&&d.failed===1&&d.passed===series.length)
need(series.length>=Math.min(169,Math.floor((p.time-d.start-120)/3600)))
for(const [i,x] of series.entries()){
 need(x.index===i+1&&x.ok&&x.sent===3&&x.confirmed===3&&x.model===(x.index%12===0))
 need(Math.abs(x.at-(d.start+x.index*3600))<=120)
}
checkProof(d.latest,latest)
if(d.lastModel)checkProof(d.lastModel,series.filter(x=>x.model).at(-1)||d.correction)
need(!d.end||complete)
console.log('Three signed exchanges verified.',complete?'168 hours observed.':'Observation in progress.')
