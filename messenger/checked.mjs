// Inspect the inbox only for a previously agreed, exact text or checksum grant.
// There is no message ID, nested command, acknowledgement or inference here.
import {address,check,hex,must,now} from '../mesh/wire.mjs'

export const checkedProfile=Object.freeze({version:1,inbox:true,maxItems:4})

function current(h,p){
 const g=h.permit(p.src,p.dst,p.mask===1?'text':'request',p.rev)
 must(g.mask===p.mask&&g.until===p.until&&Math.abs(p.at-now())<60,403)
}

export async function checkedRead(h,cmd){
 const [,from,key,box]=address(cmd.p.src)
 const p=check(cmd,key,'contact.inbox','src dst id at relay mask rev until')
 const [,dest,other,remoteBox]=address(p.dst)
 must(from===h.self&&dest!==from&&other!==key&&remoteBox!==box,403)
 must(p.relay===h.key.key&&h.peer(dest).key!==p.relay&&hex(p.id),403)
 must(Number.isSafeInteger(p.rev)&&p.rev>0&&Number.isSafeInteger(p.until)&&
      Number.isSafeInteger(p.at)&&(p.mask===1||p.mask===12),403)
 current(h,p)
 // Consume one nonce before the first cross-relay await, including for empty batches.
 h.slots.later.remember(cmd)
 const items=await h.collectInbox(p.src,p.dst,dest)
 current(h,p)
 return h.reply(cmd,{rev:p.rev,mask:p.mask,until:p.until,items})
}
