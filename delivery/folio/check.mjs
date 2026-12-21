// Verify locally. No network calls, no credential/profile discovery.
import {readFileSync,lstatSync} from 'node:fs'
import {inspectFolio,limits} from './verify.mjs'
function read(path){
 const file=lstatSync(path)
 if(!file.isFile()||!file.size||file.size>limits.bytes)throw Error()
 const bytes=readFileSync(path)
 if(bytes.length!==file.size)throw Error()
 return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
}
try{
 const args=process.argv.slice(2)
 const expect=args[0]==='--expect'?args.splice(0,2)[1]:null
 if(args.length<1||args.length>limits.files||expect!==null&&!/^[0-9a-f]{64}$/.test(expect))throw Error()
 const files=args.map(read)
 const pins=JSON.parse(readFileSync(new URL('../../messenger/pins.json',import.meta.url)))
 const r=await inspectFolio(files,pins)
 if(expect!==null&&r.digest!==expect)throw Error()
 const {complete,offline,duplicates,signatures,matched,digest,executionConfirmed,operatorsVerified,liveGrantChecked}=r
 console.log(JSON.stringify({complete,offline,entries:r.entries.length,duplicates,signatures,
  matched,digest,expectedCompared:expect!==null,executionConfirmed,operatorsVerified,liveGrantChecked}))
 if(!complete)process.exitCode=2
}catch{
 console.error('Unable to verify this set. Check the original files and any expected digest.')
 process.exitCode=1
}
