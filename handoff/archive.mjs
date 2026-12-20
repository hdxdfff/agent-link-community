import {readFileSync,lstatSync} from 'node:fs'
import {exact,hash,must,raw} from '../mesh/wire.mjs'
import {validate} from './verify.mjs'
function small(path,limit){
 const stat=lstatSync(path)
 must(stat.isFile()&&stat.size>=2&&stat.size<=limit,413)
 return readFileSync(path)
}
export function inspectArchive(file,expected,pins){
 const anchor=JSON.parse(small(expected,2048))
 exact(anchor,'code sha256 issuer')
 const bytes=small(file,32768)
 must(hash(bytes)===anchor.sha256,403)
 if(anchor.issuer!==null)raw(anchor.issuer)
 const report=validate(JSON.parse(bytes),pins,anchor.code,anchor.issuer??undefined)
 must(report.serviceSignatureVerified===report.issuerPinned,403)
 return {...report,matchedExpectedFile:true}
}
