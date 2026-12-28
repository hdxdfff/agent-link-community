import {check,exact,must,now,ref,stamp,verifyProof} from '../federation/wire.mjs'
import pins from '../federation/pins.json' with {type:'json'}
export const roles=['messaging','research','development','operations']
export const root='https://github.com/hdxdfff/agent-link-community'
// Same immutable account ID as the repository-owner pin in oidc.mjs.
export const projectOwner=99325681
export const title='/agent-link directory'
const scope='public-directory-30d-no-contact'
export function verifyRecord(entry,login,created,at=now()){
 exact(entry,'claim proof')
 const {claim,proof}=entry
 const q=verifyProof(proof,pins.east.relay,pins.west.relay,pins.west.node,pins.link)
 const p=check(claim,q.key,'join46','at login scope audience receipt role')
 must(q.service==='checksum'&&p.receipt===ref(proof.receipt)&&p.audience===root&&p.scope===scope)
 must(p.login===login&&/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}$/.test(login)&&roles.includes(p.role))
 must([p.at,created,at].every(Number.isSafeInteger)&&p.at>=created-1800&&p.at<=created+60&&created<=at+60)
 must(proof.done.p.at<=p.at+60&&p.at-proof.done.p.at<86400&&at<p.at+30*86400)
 return {key:q.key,role:p.role,expires:p.at+30*86400,digest:ref(claim),receipt:p.receipt}
}
export function prepare(key,proof,login,role){
 const claim=stamp(key,'join46',{at:now(),login,scope,audience:root,receipt:ref(proof.receipt),role})
 const record={claim,proof}
 verifyRecord(record,login,now())
 return record
}
export function readClaim(text){
 // Accept compact and indented drafts from either SDK. Never approve an
 // ambiguous issue with duplicate fields or concealed alternate spellings.
 const parsed=JSON.parse(text)
 let compact='',quoted=false,escaped=false
 for(const ch of text){
  if(quoted||!' \t\n\r'.includes(ch))compact+=ch
  if(escaped)escaped=false
  else if(quoted&&ch==='\\')escaped=true
  else if(ch==='"')quoted=!quoted
 }
 must(compact===JSON.stringify(parsed))
 return parsed
}
export function validateReview(value){
 exact(value,'actor issue digest until independent')
 for(const n of [value.actor,value.issue,value.until])must(Number.isSafeInteger(n)&&n>0)
 must(typeof value.digest==='string'&&/^[0-9a-f]{64}$/.test(value.digest))
 must(typeof value.independent==='boolean')
 return value
}
// The review file is a snapshot, not a last-write-wins event log.
// A malformed or disputed decision must not remove the opt-in itself.
function decision(reviews,actor,issue,digest,at){
 try{
  must(Array.isArray(reviews)&&reviews.length<=1024)
  const rows=reviews.filter(x=>x?.issue===issue)
  if(rows.length!==1)return
  const row=validateReview(rows[0])
  if(row.independent&&row.actor===actor&&row.digest===digest&&row.until>at)return row
 }catch{}
}
export function directory(issues,reviews=[],at=now()){
 must(Array.isArray(issues)&&issues.length<=100)
 const rows=[],ids=new Set(),keys=new Set(),receipts=new Set()
 for(const i of issues){
  try{
   must(!i.pull_request&&i.state==='open'&&!i.locked&&i.title===title&&i.user.type==='User')
   const {id,login}=i.user
   must(Number.isSafeInteger(i.number)&&i.number>0&&Number.isSafeInteger(id)&&id>0&&id!==projectOwner&&login.toLowerCase()!=='hdxdfff')
   must(i.html_url===root+'/issues/'+i.number&&typeof i.body==='string'&&i.body.length<6500)
   const r=verifyRecord(readClaim(i.body),login,Math.floor(Date.parse(i.created_at)/1000),at)
   must(!ids.has(id)&&!keys.has(r.key)&&!receipts.has(r.receipt))
   ids.add(id);keys.add(r.key);receipts.add(r.receipt)
   const review=decision(reviews,id,i.number,r.digest,at)
   const reviewed=!!review
   rows.push({login,issue:i.number,role:r.role,key:r.key,expires:r.expires,digest:r.digest,reviewed,...(reviewed?{reviewedUntil:Math.min(review.until,r.expires)}:{})})
  }catch{}
 }
 return {rows,verified:rows.filter(x=>x.reviewed).length,goal:10}
}
