#!/usr/bin/env node
// No network or credentials. The admission file stays private.
import {read,save} from '../pilot/files.mjs'
import {access} from './access.mjs'
import {must,now} from '../mesh/wire.mjs'

function main(argv){
 const [pins,file,minutes,scope,one,two]=argv
 if(pins==='--help'){
  console.log('node station/admission.mjs PINS.json NEW.json MINUTES text|checksum|both CARD_A.json CARD_B.json')
  console.log('node station/admission.mjs PINS.json EXISTING.json')
  return
 }
 must(argv.length===2||argv.length===6)
 const prepare=argv.length===6
 if(prepare)must(/^[1-9][0-9]{0,3}$/.test(minutes)&&Number(minutes)>=2&&Number(minutes)<=1440)
 const request=prepare?{cards:[read(one).card,read(two).card],until:now()+Number(minutes)*60,scope}:read(file)
 const view=access(read(pins),request)
 if(prepare)save(file,request)
 console.log(JSON.stringify({...view,expires:new Date(view.until*1000).toISOString(),granted:false,offline:true},null,2))
}
try{main(process.argv.slice(2))}catch{
 console.error('Check the signed cards, approval window, pair and new output path. Use --help.')
 process.exitCode=1
}
