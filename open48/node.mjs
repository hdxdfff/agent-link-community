import {lstatSync,readFileSync,writeFileSync} from 'node:fs'
import {keypair,must,stamp,check} from '../federation/wire.mjs'
import {Agent} from './sdk.mjs'

export function open(file,options){
 try{writeFileSync(file,JSON.stringify(keypair()),{flag:'wx',mode:0o600})}
 catch(e){if(e.code!=='EEXIST')throw e}
 const s=lstatSync(file)
 must(s.isFile()&&s.nlink===1&&s.size<1024)
 must(process.platform==='win32'||(s.uid===process.getuid()&&!(s.mode&0o077)))
 const k=JSON.parse(readFileSync(file))
 check(stamp(k,'self48',{version:1}),k.key,'self48','version')
 return new Agent(k,fetch,options)
}
