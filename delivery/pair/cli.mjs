// Verify and print a redacted summary. No network requests or credentials.
import {lstatSync,openSync,closeSync,readSync,fstatSync,readFileSync} from 'node:fs'
import {bounds,verifyArchive,need} from './check.mjs'
import {matchArchives} from './match.mjs'

function read(path){
 const first=lstatSync(path)
 need(first.isFile()&&first.size>0&&first.size<=bounds.archive)
 const fd=openSync(path,'r')
 try{
  const file=fstatSync(fd)
  need(file.isFile()&&file.dev===first.dev&&file.ino===first.ino&&file.size===first.size)
  const buf=new Uint8Array(file.size+1)
  let n=0
  while(n<buf.length){
   const got=readSync(fd,buf,n,buf.length-n,null)
   if(!got)break
   n+=got
  }
  need(n===first.size)
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(buf.subarray(0,n))
 }finally{closeSync(fd)}
}

try{
 const args=process.argv.slice(2)
 const has=args[0]==='--expect'
 const expected=has?args.splice(0,2)[1]:null
 need((args.length===1||args.length===2&&has)&&(!has||/^[a-f0-9]{64}$/.test(expected)))
 const pins=JSON.parse(readFileSync(new URL('../../messenger/pins.json',import.meta.url)))
 if(args.length===2){
  console.log(JSON.stringify(await matchArchives(read(args[0]),read(args[1]),pins,expected)))
 }else{
  const v=await verifyArchive(read(args[0]),pins)
  const {code,observer,at,signatures,confirmations,report,offline,operatorsVerified,executionConfirmed,liveGrantChecked}=v
  need(!has||expected===code)
  console.log(JSON.stringify({complete:true,offline,observer,at,entries:report.entries.length,
   matched:report.matched,signatures,confirmations,digest:report.digest,code,expectedCompared:has,
   operatorsVerified,executionConfirmed,liveGrantChecked}))
 }
}catch{
 console.error('Cannot confirm this exchange. Check the original joint receipt and any expected code.')
 process.exitCode=1
}
