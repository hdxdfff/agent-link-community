import {readFileSync,lstatSync} from 'node:fs'
import {verifyLater} from './later-receipt.mjs'
try{
 const path=process.argv[2]==='--sample'?new URL('./deferred.json',import.meta.url):process.argv[2]
 const st=lstatSync(path)
 if(!st.isFile()||st.size>24000)throw Error()
 const record=JSON.parse(readFileSync(path,'utf8'))
 console.log(JSON.stringify(verifyLater(record),null,2))
}catch{console.error('Unverified receipt. Use node assistant/verify-later.mjs FILE or --sample.');process.exitCode=1}
