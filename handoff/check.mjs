#!/usr/bin/env node
// Purely offline. Pinned Agent Link relay keys come from the release, not a receipt.
import {readFileSync,lstatSync} from 'node:fs'
import {exact,hash,must,raw} from '../mesh/wire.mjs'
import {validate} from './verify.mjs'

function small(path,limit){
 const stat=lstatSync(path)
 must(stat.isFile()&&stat.size>=2&&stat.size<=limit,413)
 return readFileSync(path)
}
try{
 const [file,expected]=process.argv.slice(2)
 if(file==='--help'&&process.argv.length===3){
  console.log('node handoff/check.mjs RECEIPT.json EXPECTED.json')
 }else{
  must(process.argv.length===4)
  const pins=JSON.parse(readFileSync(new URL('../messenger/pins.json',import.meta.url)))
  const anchor=JSON.parse(small(expected,2048))
  exact(anchor,'code sha256 issuer')
  const bytes=small(file,32768)
  must(hash(bytes)===anchor.sha256,403)
  if(anchor.issuer!==null)raw(anchor.issuer)
  const report=validate(JSON.parse(bytes),pins,anchor.code,anchor.issuer??undefined)
  must(report.serviceSignatureVerified===report.issuerPinned,403)
  console.log(JSON.stringify({...report,matchedExpectedFile:true},null,2))
 }
}catch(e){
 console.error('Offline handoff verification failed. Check the original file, comparison code, issuer and release pins.')
 process.exitCode=1
}
