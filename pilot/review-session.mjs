// Private operator files stay local. Only start/reply open the operator key.
import {lstatSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {isDeepStrictEqual as equal} from 'node:util'
import {must,now,exact} from '../mesh/wire.mjs'
import {reviewFormat,reviewedRound,inspectStart,signReview,verifyReview} from './operator-review.mjs'
import {read} from './read.mjs'

const single='review-start.json',both='review-pair.json'
function optional(file){
 if(!lstatSync(file,{throwIfNoEntry:false}))return null
 const data=read(file,true)
 must(data&&typeof data==='object',403)
 return data
}
function readState(path,expected){
 const f=lstatSync(path)
 must(f.isDirectory()&&(process.platform==='win32'||(!(f.mode&0o077)&&f.uid===process.getuid())),403)
 const get=n=>read(join(path,n),true)
 const receipt=get('receipt.json')
 const r=reviewedRound(receipt,expected)
 const mine=get('offer.json')
 const side=r.deal.entries.findIndex(x=>equal(x,mine))
 must(side!==-1&&equal(receipt.bundle.votes[side],get('approval.json')),403)
 must(equal(get('record.json'),{bundle:receipt.bundle,closed:receipt.closures[side]}),403)
 must(equal(get('closure.json'),{closed:receipt.closures[side]}),403)
 const starts=side===r.first
 const singleFile=optional(join(path,single))
 const pair=optional(join(path,both))
 if(singleFile){
  exact(singleFile,'format first')
  must(starts&&singleFile.format===reviewFormat,403)
  inspectStart(r,singleFile.first)
 }
 if(pair){
  verifyReview(receipt,expected,pair)
  if(starts)must(singleFile&&pair.first===singleFile.first,403)
 }
 const first=starts?singleFile?.first:pair?.first
 const until=first?inspectStart(r,first).until:r.expires
 return {path,receipt,r,side,starts,first,pair,until}
}
function summary(state){
 const {r,starts,first,pair,side,until}=state
 return {side:starts?'A':'B',own:r.deal.nodes[side].name,other:r.deal.nodes[1-side].name,
  phase:pair?'both-signed':first?'started':'closed',receiptSignatures:r.result.signatures,
  operatorSignatures:pair?2:first?1:0,sameNamespace:r.deal.commonNamespace,
  replyBy:new Date(until*1000).toISOString(),windowClosed:now()>=until,
  independentOperatorConfirmed:false,humanReviewConfirmed:false,modelCalls:0,
  workAuthorized:false,publicationAuthorized:false,networkRequests:0}
}
function preview(s,incoming,expected){
 if(s.starts){
  must(s.first,409)
  const candidate={format:reviewFormat,first:s.first,reply:incoming}
  verifyReview(s.receipt,expected,candidate)
  if(s.pair)must(equal(candidate,s.pair),409)
  return candidate
 }
 const start=inspectStart(s.r,incoming)
 if(s.pair)must(s.pair.first===incoming,409)
 return start
}
export async function reviewCommand(action,folder,expected,{incoming,reviewed=false}={}){
 const path=resolve(folder)
 const initial=readState(path,expected)
 const write=action==='start'||action==='reply'
 must(reviewed===write,403)
 const requiresLine=['inspect','reply','finish'].includes(action)
 must(requiresLine?typeof incoming==='string':incoming===undefined)
 if(action==='status')return summary(initial)
 if(action==='inspect'){
  const info=preview(initial,incoming,expected)
  const until=initial.starts?initial.until:info.until
  return {...summary(initial),incomingMatches:true,windowClosed:now()>=until,
   replyBy:new Date(until*1000).toISOString()}
 }
 if(action==='show'){
  must(initial.first&&now()<initial.until,410)
  return {line:initial.starts?initial.first:initial.pair.reply}
 }
 if(action==='finish'){
  must(initial.starts,403)
  const candidate=preview(initial,incoming,expected)
  if(!initial.pair){
   const {save}=await import('./files.mjs')
   try{save(join(path,both),candidate)}catch(e){if(e.code!=='EEXIST')throw e}
  }
  const final=readState(path,expected)
  must(equal(final.pair,candidate),409)
  return summary(final)
 }
 must(write&&initial.starts===(action==='start'),403)
 if(!initial.starts)preview(initial,incoming,expected)
 if(initial.first)return summary(initial)
 const {withTrial}=await import('./files.mjs')
 return withTrial(path,({owner,prepare,put})=>{
  const s=readState(path,expected)
  must(s.side===initial.side&&equal(initial.receipt,s.receipt),409)
  const {deal,i,vote}=prepare(s.r.deal.entries[1-s.side])
  must(deal.code===expected&&i===s.side&&equal(vote,s.receipt.bundle.votes[i]),403)
  if(!s.starts)preview(s,incoming,expected)
  if(s.first)return summary(s)
  const line=signReview(s.r,owner,s.side,incoming)
  if(s.starts)put(single,{format:reviewFormat,first:line})
  else{
   const candidate={format:reviewFormat,first:incoming,reply:line}
   verifyReview(s.receipt,expected,candidate)
   put(both,candidate)
  }
  const after=readState(path,expected)
  must(line===(s.starts?after.first:after.pair.reply),409)
  return summary(after)
 })
}
