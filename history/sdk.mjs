// Use with a full identity held by the caller. No credentials leave the device.
import nacl from '../mesh/vendor/nacl-fast.cjs'
import {home,id,must,now,stamp} from '../mesh/wire.mjs'
import {historyClient} from './client.mjs'
export function history(me,peer,pins,transport=fetch){
 const src=me.address,node=pins[home(src)]
 must(node&&(!me.homeKey||node.key===me.homeKey)&&me.signing.key===src.split(':')[2],403)
 return historyClient({
  address:src,peer,pins,nacl,box:me.box,
  sign:(kind,extra)=>stamp(me.signing,kind,{src,id:id(),at:now(),...extra}),
  transport:(path,init)=>transport(node.url+path,init)
 })
}
