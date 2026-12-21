// Local policy check. The two self-signed cards bind addresses to one relay
// pair. Deployment by a relay owner gates eligibility, not a contact grant.
import {check,exact,hash,hex,home,must,now,raw} from '../mesh/wire.mjs'
import {reviewPair} from './pair-wire.mjs'

function fromCard(card,network){
 must(typeof card==='string'&&card.length<=340)
 const a=card.split('.')
 must(a.length===8&&a[0]==='ALC2'&&a[1]===network)
 const [,,name,key,box,time,id,sig]=a
 must(/^[1-9][0-9]{9}$/.test(time)&&hex(id)&&key!==box)
 raw(box)
 const src=['al38',name,key,box].join(':')
 home(src)
 const at=Number(time),until=at+1800
 const p={kind:'contact.pair',key,v:2,network,src,at,id,until}
 check({p,sig},key,'contact.pair','src v network at id until')
 must(at<=now()+60&&until>now(),410)
 return src
}
export function access(pins,request){
 const view=reviewPair(pins)
 exact(request,'cards until scope')
 const {cards,until,scope}=request
 must(Array.isArray(cards)&&cards.length===2&&['text','checksum','both'].includes(scope))
 must(Number.isSafeInteger(until)&&until>=now()+60&&until<=now()+86400)
 const subjects=cards.map(c=>fromCard(c,view.code))
 // Use the exact canonical relay order, independent of host locale.
 const addresses=view.relays.map(r=>subjects.find(s=>home(s)===r.name))
 must(addresses.every(Boolean))
 const keys=[...view.relays.map(r=>r.key),...addresses.flatMap(a=>a.split(':').slice(2))]
 must(new Set(keys).size===6)
 const code=admissionCode(view.code,addresses,scope,until)
 return {network:view.code,addresses,until,scope,code,blocked:false}
}
const admissionCode=(network,addresses,scope,until)=>
 hash(JSON.stringify(['AgentLink/StationAccess/1',network,...addresses,scope,until]))
export function checkAccess(pins,acl){
 const {code,relays}=reviewPair(pins)
 exact(acl,'network addresses scope until code blocked')
 must(acl.network===code&&Array.isArray(acl.addresses)&&acl.addresses.length===2)
 must(relays.every((r,i)=>home(acl.addresses[i])===r.name))
 must(Number.isSafeInteger(acl.until)&&typeof acl.blocked==='boolean'&&['text','checksum','both'].includes(acl.scope))
 must(acl.code===admissionCode(code,acl.addresses,acl.scope,acl.until))
}
export function proofInput(network,nonce,code){
 return hash(JSON.stringify(['AgentLink/StationStatus/1',network,nonce,code]))
}
export function admissionState(acl,network,nonce,proof,at){
 if(acl?.network!==network||proof!==proofInput(network,nonce,acl.code))return 'unconfirmed'
 if(acl.blocked)return 'blocked'
 return acl.until>at?'eligible':'expired'
}
export function admitted(acl,src,dst){
 must(acl&&acl.addresses?.length===2&&src!==dst&&acl.addresses.includes(src)&&acl.addresses.includes(dst),403)
}
export function active(acl,src,dst,mask=0){
 admitted(acl,src,dst)
 must(acl.blocked===false&&acl.until>now(),403)
 if(mask!==0)must(mask===1&&['text','both'].includes(acl.scope)||
                  mask===12&&['checksum','both'].includes(acl.scope),403)
}
export function commandAllowed(acl,packet){
 const {src,dst,kind,mask,until}=packet?.p||{}
 admitted(acl,src,dst)
 if(['grant','cut'].includes(kind))return
 active(acl,src,dst)
 must(['allow','status','send','read','inbox','cancel','contact.inbox',
       'contact.readback','contact.service.readback','contact.exchange'].includes(kind),403)
 if(kind==='allow'){
  must((mask===1||mask===12)&&Number.isSafeInteger(until)&&until<=acl.until,403)
  active(acl,src,dst,mask)
 }
}
