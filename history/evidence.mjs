// Detached audit of a synthetic (or explicitly shared) receipt, never a grant.
// No wall clock or device key is used. A past receipt does not establish current access.
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {address,check,exact,hex,home,must,ref,route,D} from '../mesh/wire.mjs'
function validateProof(r,key,q){
 const p=check(r,key,'proof','for at body')
 must(p.for===ref(q)&&p.at>0&&Number.isSafeInteger(p.at)&&Math.abs(p.at-q.p.at)<=105&&typeof p.body==='string'&&p.body.length<210000)
 return JSON.parse(p.body)
}
export function audit(capture,pins){
 exact(capture,'grant request response')
 const {grant,request,response}=capture
 const {src,dst}=request.p,from=home(src),to=home(dst)
 must(from!==to&&Object.hasOwn(pins,from)&&Object.hasOwn(pins,to))
 const a=pins[from].key,b=pins[to].key
 const actor=address(src)[2],peer=address(dst)[2]
 must(new Set([actor,peer,a,b]).size===4)
 const p=check(request,actor,'history.page','src dst at id rev marker before')
 must(hex(p.id)&&hex(p.marker)&&Number.isSafeInteger(p.at)&&p.at>0&&Number.isSafeInteger(p.rev)&&p.rev>0&&Number.isSafeInteger(p.before)&&p.before>=0)
 const d=validateProof(response,a,request)
 exact(d,'marker until next items probe activation')
 const enabled=check(d.activation,actor,'history.set','src dst at id rev marker enabled')
 must(enabled.id===p.marker&&p.marker===d.marker&&enabled.src===src&&enabled.dst===dst&&enabled.rev===p.rev&&enabled.enabled===1)
 must(enabled.marker===''||hex(enabled.marker))
 must(Number.isSafeInteger(enabled.at)&&enabled.at>0&&enabled.at<=p.at+90)
 const g=validateProof(grant,a,d.activation)
 exact(g,'marker enabled until probe')
 must(g.marker===p.marker&&g.enabled===1&&Number.isSafeInteger(g.until)&&grant.p.at<g.until&&g.until<=grant.p.at+D)
 function remote(pair,cmd,at){
  exact(pair,'q receipt')
  const q=check(pair.q,a,'history.probe','id from to at tag')
  must(q.from===from&&q.to===to&&hex(q.id)&&q.tag===ref(cmd)&&Number.isSafeInteger(q.at)&&Math.abs(q.at-at)<=105)
  const v=validateProof(pair.receipt,b,pair.q)
  exact(v,'rev until')
  must(Number.isSafeInteger(v.rev)&&v.rev>0&&Number.isSafeInteger(v.until)&&v.until>at)
  return v
 }
 const start=remote(g.probe,d.activation,grant.p.at)
 const end=remote(d.probe,request,response.p.at)
 must(d.probe.q.p.id!==g.probe.q.p.id&&start.rev===end.rev&&g.until<=start.until)
 must(Number.isSafeInteger(d.until)&&d.until<=Math.min(g.until,end.until)&&d.until>response.p.at&&response.p.at>=grant.p.at-1)
 must(Array.isArray(d.items)&&d.items.length<=8)
 const seen=new Set(),records=[]
 let before=p.before||Number.MAX_SAFE_INTEGER
 for(const item of d.items){
  exact(item,'n packet ack')
  const m=route(item.packet).m,r=route(item.ack).m
  must(Number.isSafeInteger(item.n)&&item.n>0&&item.n<before)
  must(m.kind==='send'&&m.type==='text'&&m.parent===''&&!seen.has(m.id))
  must((m.src===src&&m.dst===dst)||(m.src===dst&&m.dst===src))
  must(m.at>=enabled.at&&m.at<d.until&&m.at<=response.p.at+90&&m.at>response.p.at-D)
  must(r.kind==='read'&&r.target===m.id&&r.src===m.dst&&r.dst===m.src&&r.at>=m.at-180&&r.at<=response.p.at+90)
  seen.add(m.id);before=item.n
  records.push({id:m.id,side:m.src===src?'sent':'received',packet:ref(item.packet),read:ref(item.ack)})
 }
 must(d.next===0||(d.next===before&&d.items.length===8))
 return {at:response.p.at,until:d.until,from,to,verifiedSignatures:8+records.length*2,records}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const read=f=>JSON.parse(readFileSync(f,'utf8'))
  console.log(JSON.stringify(audit(read(process.argv[2]),read(process.argv[3]||new URL('../messenger/pins.json',import.meta.url))),null,2))
 }catch{console.error('Receipt rejected. Check the complete capture and pinned public keys.');process.exitCode=1}
}
