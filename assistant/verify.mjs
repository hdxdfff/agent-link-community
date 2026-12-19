import {readFileSync,lstatSync} from 'node:fs'
import {verifyReceipt} from './receipt.mjs'
try{
 const path=process.argv[2]==='--sample'?new URL('./read.json',import.meta.url):process.argv[2]
 const st=lstatSync(path)
 if(!st.isFile()||st.size>13000)throw Error()
 const record=JSON.parse(readFileSync(path,'utf8'))
 console.log(JSON.stringify(verifyReceipt(record),null,2))
}catch{console.error('Unverified receipt. Use node assistant/verify.mjs FILE or --sample.');process.exitCode=1}
