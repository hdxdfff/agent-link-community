// Admission for a deferred text submission. A fresh grant, even with the same
// expiry, must not admit an old browser operation. The enclosed signed message
// keeps the peer's existing wire format and delivery/receipt digest.
import {address,check,exact,hex,must,now,ref,route} from '../mesh/wire.mjs'

export function checkedTextStart(host,body){
 exact(body,'p sig message')
 const {p,sig,message}=body
 const {m,from,dest}=route(message)
 must(m.kind==='send'&&m.type==='text'&&m.parent===''&&from===host.self,403)
 const key=address(m.src)[2]
 const [,to,remote,box]=address(m.dst)
 must(to===dest&&remote!==key&&box!==address(m.src)[3],403)
 const q={p,sig}
 check(q,key,'contact.text','src dst id at relay rev until target tag')
 must(p.src===m.src&&p.dst===m.dst&&hex(p.id)&&p.id!==m.id&&p.target===m.id&&p.tag===ref(message),403)
 must(p.relay===host.key.key&&host.peer(dest).key!==p.relay,403)
 must(Number.isSafeInteger(p.rev)&&p.rev>0&&Number.isSafeInteger(p.until)&&
  Number.isSafeInteger(p.at)&&Math.abs(p.at-now())<60&&Math.abs(p.at-m.at)<60,403)
 const g=host.permit(m.src,m.dst,'text',p.rev)
 must(g.mask===1&&g.until===p.until,403)
 host.slots.later.remember(q)
 // No await before Base.command captures g.rev. Base checks the same
 // revision again after probing the other relay and before inserting mail.
 return message
}
