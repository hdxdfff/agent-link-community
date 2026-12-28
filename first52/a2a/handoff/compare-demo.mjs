// Reproduce the upstream maintainer's offline control using the reviewed file only.
// No account, URL option, hosted transport or access to a desktop profile.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {lstatSync,readFileSync} from 'node:fs'

const sourcePin='eef05d3fb059785248d5df489e96d02a0b3d969682ed03b30f5e0ecc78b4032b'
const samplePin='8119bcb0d3ea273089024674b5401dc656970036b8c83ab0eebde77dc98d22d4'
const sha=data=>createHash('sha256').update(data).digest('hex')

async function check(){
 assert.equal(process.argv.length,3)
 assert.equal(process.permission.has('child'),false)
 assert.equal(process.permission.has('fs.write'),false)
 const path=process.argv[2]
 const info=lstatSync(path)
 assert(info.isFile()&&info.nlink===1&&info.size>0&&info.size<=8192)
 const source=readFileSync(path)
 assert.equal(sha(source),sourcePin)
 const csv=readFileSync(new URL('./sample.csv',import.meta.url),'utf8').replaceAll('\r\n','\n').replace(/\n$/,'')
 assert.equal(sha(csv),samplePin)
 let calls=0
 Object.defineProperty(globalThis,'fetch',{configurable:false,writable:false,value(){
  calls++
  throw Error('Offline check only')
 }})
 // Import exactly the verified local bytes. No reopening a mutable path.
 const {SYNTHETIC_CSV,OFFLINE_REPORT,buildVerifiedHandoff}=
   await import('data:text/javascript;base64,'+source.toString('base64'))
 assert.equal(SYNTHETIC_CSV,csv)
 const original=buildVerifiedHandoff(OFFLINE_REPORT)
 assert.equal(original.quality.input_rows,4)
 assert.equal(original.quality.unique_rows,3)
 assert.equal(original.quality.duplicates_removed,1)
 const metrics=Object.fromEntries(original.chart_data.map(x=>[x.metric,x.value]))
 assert.deepEqual(metrics,{units_total:9,unique_transactions:3})

 const changed=structuredClone(OFFLINE_REPORT)
 changed.unique_rows=4
 changed.duplicates_removed=0
 assert.throws(()=>buildVerifiedHandoff(changed),{message:'unique_rows did not match the synthetic contract'})
 assert.deepEqual(buildVerifiedHandoff(OFFLINE_REPORT),original)
 assert.equal(calls,0)
 return {scope:'offline-synthetic-report',sourceSha256:sourcePin,original:metrics,
   modified:{unique_rows:4,duplicates_removed:0,forwarded:false,firstMismatch:'unique_rows'},
   originalStillPasses:true,fetchCalls:calls,authorization:'none'}
}

check().then(result=>console.log(JSON.stringify(result))).catch(()=>{
 console.error('No comparison. Use the offline command and exact upstream file in the guide.')
 process.exitCode=1
})
