import {readFileSync} from 'node:fs'
import {need} from './wire.mjs'
import {origin} from './client.mjs'
import {inspectStudy} from './observation.mjs'

const file=process.argv[2]
const result=file?JSON.parse(readFileSync(file)):await fetch(origin+'/v1/study',{
 redirect:'error',signal:AbortSignal.timeout(20000)
}).then(r=>{need(r.ok);return r.json()})
const report=inspectStudy(result,{live:!file})
console.log(JSON.stringify(report))
if(report.strict==='failed'){
 console.error('Verified the latest three signed exchanges. Study timing failed.',report.anomalies)
 process.exitCode=1
}else console.log('Three signed exchanges verified.',report.strict==='passed'?'168 hours observed.':'Observation in progress.')
