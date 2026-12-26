import {readFileSync} from 'node:fs'
import {deepStrictEqual,equal} from 'node:assert/strict'
import {reconcile} from '../ten47/bilateral.mjs'
const files=process.argv.slice(2)
if(!files.length)throw Error('supply signed exchange files')
for(const file of files){
 const {record,acks,hash,result}=JSON.parse(readFileSync(file,'utf8'))
 const v=reconcile(record,hash,acks)
 deepStrictEqual(v,result)
 equal(v.operatorSignatures,2)
 equal(v.independentOwnership,null)
 console.log(JSON.stringify({file,results:v.results,independentOwnership:v.independentOwnership}))
}
