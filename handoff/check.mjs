#!/usr/bin/env node
// Purely offline. Pinned Agent Link relay keys come from the release, not a receipt.
import {readFileSync} from 'node:fs'
import {must} from '../mesh/wire.mjs'
import {inspectArchive} from './archive.mjs'
try{
 const [file,expected]=process.argv.slice(2)
 if(file==='--help'&&process.argv.length===3){
  console.log('node handoff/check.mjs RECEIPT.json EXPECTED.json')
 }else{
  must(process.argv.length===4)
  const pins=JSON.parse(readFileSync(new URL('../messenger/pins.json',import.meta.url)))
  console.log(JSON.stringify(inspectArchive(file,expected,pins),null,2))
 }
}catch(e){
 console.error('Offline handoff verification failed. Check the original file, comparison code, issuer and release pins.')
 process.exitCode=1
}
