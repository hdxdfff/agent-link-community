// Offline command-line interface. This module never resolves a URL or contacts a relay.
import {openSync,closeSync,lstatSync,fstatSync,readSync} from 'node:fs'
import {must} from '../mesh/wire.mjs'
import {messengerPins} from '../assistant/receipt.mjs'
import {verifyExchangeSide as one,verifyExchange as two} from './exchange-core.mjs'

const limit=24576
export function readExchangeFile(file){
 const st=lstatSync(file)
 must(st.isFile()&&st.size>0&&st.size<=limit)
 const fd=openSync(file,'r')
 try{
  const s=fstatSync(fd)
  must(s.isFile()&&s.size===st.size&&s.dev===st.dev&&s.ino===st.ino)
  const bytes=Buffer.alloc(s.size+1)
  let used=0
  while(used<bytes.length){
   const n=readSync(fd,bytes,used,bytes.length-used,null)
   if(!n)break
   used+=n
  }
  must(used===s.size)
  return bytes.subarray(0,used)
 }finally{closeSync(fd)}
}

export async function verifyExchangeSide(bytes,{expectedCode,pins=messengerPins}={}){
 return one(bytes,{expectedCode,pins})
}

export async function verifyExchange(a,b,expectedCode,{requireClosed=true,pins=messengerPins}={}){
 return two(a,b,expectedCode,{requireClosed,pins})
}
