// Offline integration lab. Give two to sixteen locally retained Beacon directories.
// Reads only the three documented basenames. Temporary mixed anchors are
// held in a private scratch folder and removed after this offline run.
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {lstatSync,mkdtempSync,writeFileSync,unlinkSync,rmdirSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {parseJSON} from '../first-link.mjs'
import {readEvidence} from '../mcp-closed.mjs'
import {taskEvidence,taskPairEvidence} from '../mcp-task.mjs'

function run(paths){
 assert(paths.length>=2&&paths.length<=16)
 const text=f=>parseJSON(new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(readEvidence(f,512,true)))
 const records=paths.map(folder=>{
   assert(lstatSync(folder).isDirectory())
   const names=['original','complete','cancel'].map(n=>join(folder,n+'.json'))
   const [original,a,b]=names
   const codes=text(original)
   assert.equal(taskPairEvidence(...names).check().signatures,4)
   assert.equal(taskEvidence(codes.complete,a).check().outcome,'completed')
   assert.equal(taskEvidence(codes.cancel,b).check().outcome,'canceled')
   return {original,a,b,codes}
 })
 const unique=new Set(records.flatMap(r=>[r.codes.complete,r.codes.cancel]))
 assert.equal(unique.size,paths.length*2)
 let mixed=0,wrongCode=0,differentTrials=0
 const dir=mkdtempSync(join(tmpdir(),'agent-link-anchor-'))
 const scratch=join(dir,'mixed.json')
 try{for(const first of records)for(const other of records){
   if(first===other)continue
   assert.throws(()=>taskPairEvidence(first.original,first.a,other.b))
   assert.throws(()=>taskPairEvidence(first.original,other.a,first.b))
   mixed+=2
   assert.throws(()=>taskEvidence(first.codes.complete,other.a))
   assert.throws(()=>taskEvidence(first.codes.cancel,other.b))
   wrongCode+=2
   // Each pairing passes both individual checks with its own matching code.
   // The combined check must still reject this different-workspace pair.
   writeFileSync(scratch,JSON.stringify({complete:first.codes.complete,cancel:other.codes.cancel}),{mode:0o600,flag:'wx'})
   assert.throws(()=>taskPairEvidence(scratch,first.a,other.b))
   unlinkSync(scratch)
   differentTrials++
 }}finally{
   if(existsSync(scratch))unlinkSync(scratch)
   rmdirSync(dir)
 }
 return {trials:paths.length,verifiedRecords:unique.size,verifiedSignatures:2*unique.size,
  mixedRejected:mixed,wrongCodeRejected:wrongCode,crossTrialRejected:differentTrials,authorization:'none'}
}
try{console.log(JSON.stringify(run(process.argv.slice(2))))}
catch{console.error('Use separate, valid Beacon trial folders. No verdict.');process.exitCode=1}
