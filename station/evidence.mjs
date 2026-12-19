// A linked pair of encrypted packets, not a claim about the operators or plaintext.
import {route,must,ref,home,raw,check} from '../mesh/wire.mjs'
import {verifyStatus} from '../mesh/sdk.mjs'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
export function exchange(profile,request,response){
 const checked=(entry,type)=>{
  const {m,from,dest}=route(entry.packet)
  must(m.kind==='send'&&m.type===type&&profile[from].key!==profile[dest].key)
  raw(profile[from].key);raw(profile[dest].key)
  const {q}=entry.status,s=verifyStatus(entry.status,profile)
  must(s.state==='read'&&s.tag===ref(entry.packet)&&s.id===m.id&&q.p.src===m.src&&q.p.dst===m.dst)
  const d=JSON.parse(entry.status.receipt.p.body)
  const read=JSON.parse(d.notice.p.claim).p
  must(Math.abs(read.at-m.at)<=86580&&read.at>=m.at-180)
  return m
 }
 const a=checked(request,'request'),b=checked(response,'result')
 must(a.dst===b.src&&b.dst===a.src&&b.parent===a.id&&b.id!==a.id&&b.at>=a.at-180)
 return {from:home(a.src),to:home(b.src),request:a.id,result:b.id,verifiedReads:2,independentControl:'requires separate review'}
}
export function finding(card,f,key){
 const c=check(card,key,'model','model at')
 const p=check(f,key,'finding','model id at incident label')
 must(p.model===c.model)
 return p
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [pins,a,b]=process.argv.slice(2).map(f=>JSON.parse(readFileSync(f)))
 console.log(JSON.stringify(exchange(pins,a,b)))
}
