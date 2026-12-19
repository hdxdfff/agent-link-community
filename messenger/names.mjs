import {check,stamp,must,now,home,address,hex,id} from '../mesh/wire.mjs'
export const validName=s=>typeof s==='string'&&/^[a-z][a-z0-9-]{2,30}$/.test(s)&&!['admin','beacon','support','system','official','constructor','prototype'].includes(s)
export function lookup(handle,profile){
 must(typeof handle==='string'&&handle.length<=160)
 const [alias,domain,...rest]=handle.trim().toLowerCase().split('@')
 must(validName(alias)&&!rest.length&&Boolean(domain))
 const entry=Object.entries(profile).find(([,r])=>r.url==='https://'+domain)
 must(entry,403)
 return {alias,node:entry[0],pin:entry[1]}
}
export const claim=(me,name,op='claim')=>stamp(me.signing,op,{name,src:me.address,at:now(),id:id()})
export function verifyClaim(q,node){
 const p=check(q,address(q.p.src)[2],'claim','src name at id')
 must(validName(p.name)&&home(p.src)===node&&hex(p.id)&&Number.isInteger(p.at)&&Math.abs(now()-p.at)<90)
 return p
}
export function resolved(card,handle,profile){
 const {node,pin,alias}=lookup(handle,profile)
 const p=check(card,pin.key,'alias','name at alias addr')
 must(p.name===node&&p.alias===alias&&home(p.addr)===node&&Number.isInteger(p.at)&&Math.abs(now()-p.at)<90)
 return p.addr
}
