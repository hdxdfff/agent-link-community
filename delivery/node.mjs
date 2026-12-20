import {lstatSync,readFileSync} from 'node:fs'
import nacl from '../mesh/vendor/nacl-fast.cjs'
import {parseDelivery,encodeDelivery,verifyDelivery} from './proof.mjs'
import {messengerPins} from '../assistant/receipt.mjs'
export {encodeDelivery}
export const checkReceipt=(record,pins=messengerPins)=>verifyDelivery(record,{pins,nacl})
export function checkFile(filename,pins=messengerPins){
 const info=lstatSync(filename)
 if(!info.isFile()||info.size>12288)throw Error('Invalid evidence file')
 const bytes=readFileSync(filename)
 if(bytes.length>12288)throw Error('Record too large')
 return checkReceipt(parseDelivery(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),pins)
}
// Verify the exact command returned by client.status(), even when called after an outage.
export async function capture(response,{src,dst,id,tag,pins=messengerPins}){
 const {q:query,receipt}=response
 const record=structuredClone({query,receipt})
 const expected={src,dst,id,tag,now:Math.floor(Date.now()/1000)}
 const result=await verifyDelivery(record,{pins,nacl,expected})
 return {record,result}
}
