import {address,check,exact,stamp,must,id,now,ref,D,home} from '../mesh/wire.mjs'
import {messengerPins} from '../assistant/receipt.mjs'
import {laterProfile} from '../assistant/later-protocol.mjs'
export function verifyCapacity(record,profile=messengerPins){
 exact(record,'query receipt')
 const {query,receipt}=record
 const p=check(query,address(query.p.src)[2],'agent.capacity','src at id turns')
 const h=home(p.src)
 must(Object.hasOwn(profile,h)&&Number.isSafeInteger(p.at)&&/^[a-f0-9]{32}$/.test(p.id)&&Number.isInteger(p.turns)&&p.turns>=1&&p.turns<=3,403)
 const r=check(receipt,profile[h].key,'proof','for at body')
 must(r.for===ref(query)&&Number.isSafeInteger(r.at)&&Math.abs(r.at-p.at)<=65&&typeof r.body==='string'&&r.body.length<=700,403)
 const d=JSON.parse(r.body)
 exact(d,'at window bookings claims open busy dailyBookings dailyClaims maxOpen available turns retryAt')
 must(Object.values(d).every(x=>Number.isSafeInteger(x)&&x>=0))
 must(d.at>0&&d.at<=r.at&&d.at>=r.at-5&&d.window===D&&d.turns===p.turns)
 must(d.dailyBookings===laterProfile.daily&&d.dailyClaims===16&&d.maxOpen===laterProfile.maxOpen)
 must(d.open<=d.maxOpen&&d.open<=d.bookings&&d.busy<=1&&d.busy<=d.claims&&d.bookings<=d.dailyBookings&&d.claims<=d.dailyClaims)
 must(d.available===Math.min(d.dailyBookings-d.bookings,d.dailyClaims-d.claims))
 must(d.retryAt>=d.at&&d.retryAt<=d.at+D+61)
 const enough=d.available>=p.turns&&d.busy===0&&d.open<d.maxOpen
 must((d.retryAt===d.at)===enough,403)
 return {...d,enough,checkedUTC:new Date(d.at*1000).toISOString(),
  estimateUTC:enough?null:new Date(d.retryAt*1000).toISOString(),reserved:false}
}
export async function capacity({me,profile=messengerPins,transport=fetch,turns}){
 const src=me.address,node=profile[home(src)]
 must(node&&node.key===me.homeKey&&me.signing.key===address(src)[2]&&Number.isInteger(turns)&&turns>=1&&turns<=3)
 const query=stamp(me.signing,'agent.capacity',{src,id:id(),at:now(),turns})
 const r=await transport(node.url+'/v1/cmd',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(query),
  signal:AbortSignal.timeout(15000),redirect:'error'})
 must(r.ok,r.status)
 const data=await r.text()
 must(data.length<1400,413)
 const record={query,receipt:JSON.parse(data)}
 const summary=verifyCapacity(record,profile)
 must(Math.abs(summary.at-now())<=60,408)
 return {record,summary}
}
