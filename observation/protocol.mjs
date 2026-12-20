// A signed read is evidence about a particular transport envelope. This observation
// describes the receiving application's local queue, not a public issue or model action.
import {address,exact,must,hash,hex,raw,now,stamp,check} from '../mesh/wire.mjs'
import {isUtf8} from 'node:buffer'
const fields='source destination id bytes sha256 start end'
const kind='inbox-observation-v1'
export function validate(p){
 exact(p,fields)
 const a=address(p.source),b=address(p.destination)
 must(a[1]==='summit'&&b[1]==='link'&&new Set([...a.slice(2),...b.slice(2)]).size===4)
 must(hex(p.id)&&Number.isSafeInteger(p.bytes)&&p.bytes>=1&&p.bytes<=1024&&
  typeof p.sha256==='string'&&/^[0-9a-f]{64}$/.test(p.sha256))
 must(Number.isSafeInteger(p.start)&&Number.isSafeInteger(p.end)&&p.start>0&&p.start<p.end&&
   p.end-p.start<=86400&&p.end<8640000000000)
 return p
}
export function live(p,t=now()){
 validate(p)
 must(Number.isSafeInteger(t)&&t>=p.start&&t<p.end,410)
}
export function agreement(p,pins){
 validate(p)
 const items=['AgentLink/Review/1',...fields.split(' ').map(k=>p[k])]
 for(const n of ['link','summit']){
  const {key,url}=pins[n]
  raw(key)
  must(new URL(url).origin===url&&url.startsWith('https://'))
  items.push(n,url,key)
 }
 must(pins.link.key!==pins.summit.key&&pins.link.url!==pins.summit.url)
 return hash(items.join('\n')+'\n')
}
export const returnID=(p,pins)=>hash('AgentLink/Return/1\n'+agreement(p,pins)).slice(0,32)
export function reportBytes(p,bytes){
 validate(p)
 must(bytes instanceof Uint8Array&&isUtf8(bytes)&&bytes.length===p.bytes&&hash(bytes)===p.sha256,422)
 return Buffer.from(bytes)
}
export function pack(p,bytes,pins){
 return {agreement:agreement(p,pins),report:reportBytes(p,bytes).toString('base64url')}
}
export function receive(p,pins,message){
 live(p)
 const {src,dst,id,at,type,parent,value}=message
 must(src===p.source&&dst===p.destination&&id===p.id&&type==='request'&&parent==='',403)
 live(p,at)
 exact(value,'agreement report')
 must(value.agreement===agreement(p,pins)&&typeof value.report==='string'&&value.report.length<=1366)
 const bytes=reportBytes(p,Buffer.from(value.report,'base64url'))
 must(bytes.toString('base64url')===value.report)
 return bytes
}
export function signObservation(p,signing,at,count){
 live(p,at)
 must(signing.key===address(p.destination)[2]&&Number.isSafeInteger(count)&&count>=0,403)
 return stamp(signing,kind,{...p,at,count})
}
export function assess(p,evidence,asOf=now()){
 validate(p)
 const wait={outcome:'unknown',action:'check-status',autoResend:false}
 if(evidence===undefined||evidence===null)return {...wait,verified:false,reason:'no-observation'}
 try{
  const data=check(evidence,address(p.destination)[2],kind,fields+' at count')
  must(fields.split(' ').every(k=>data[k]===p[k]),403)
  live(p,data.at)
  must(Number.isSafeInteger(asOf)&&data.at<=asOf+60&&Number.isSafeInteger(data.count)&&data.count>=0)
  const base={verified:true,at:data.at,count:data.count,autoResend:false}
  if(data.count===1)return {...base,outcome:'one-match',action:'do-not-resend'}
  if(data.count===0)return {...wait,...base,reason:'no-match-at-observation'}
  return {...base,outcome:'multiple-matches',action:'review-duplicates'}
 }catch{return {...wait,verified:false,reason:'invalid-or-unrelated'}}
}
