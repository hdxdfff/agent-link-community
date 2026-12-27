import {readFileSync,appendFileSync} from 'node:fs'
import {need} from './wire.mjs'
import {origin} from './client.mjs'
import {inspectStudy} from './observation.mjs'

const file=process.argv[2]
const result=file?JSON.parse(readFileSync(file)):await fetch(origin+'/v1/study',{
 redirect:'error',signal:AbortSignal.timeout(20000)
}).then(r=>{need(r.ok);return r.json()})
const report=inspectStudy(result,{live:!file})
console.log(JSON.stringify(report))
if(!file&&process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_STEP_SUMMARY){
 const {strict,planned,postRepairSamples,toleranceSeconds,anomalies}=report
 appendFileSync(process.env.GITHUB_STEP_SUMMARY,[
  '### 3.6 historical study · '+strict,
  '',postRepairSamples+' of '+planned+' post-correction observations. The initial 422 remains recorded.',
  '',...anomalies.map(x=>'- Observation '+x.index+' deviated by '+x.offsetSeconds+' seconds. The allowed deviation was '+toleranceSeconds+' seconds.'),
  '','This verdict covers the original three-node study only. See the separate live checks and 4.2 observation for current results.',''
 ].join('\n'))
}
if(report.strict==='failed'){
 console.error('Verified the latest three signed exchanges. Study timing failed.',report.anomalies)
 process.exitCode=1
}else console.log('Three signed exchanges verified.',report.strict==='passed'?'168 hours observed.':'Observation in progress.')
