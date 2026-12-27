import test from 'node:test'
import assert from 'node:assert/strict'
import sample from '../first52/example.json' with {type:'json'}
import {validate} from './public/trial.js'
import {formURL,observeListing,priorIssue,validLogin,verifyListing,
 applicationReader,memberCurrent,previewRetry,previewUntil} from './public/listing.mjs'
import {validLogin as sdkAccount,observation} from '../first52/listing.mjs'

const at=1800000000,login='Independent-Example',key='A'.repeat(43),digest='0'.repeat(64)
const receipt={login,key,role:'research',digest,at,expires:at+2592000,submitBy:at+1800}
const item={login,key,role:receipt.role,digest,expires:receipt.expires,issue:12,reviewed:false}
const official=(...rows)=>({at,members:{at,rows,available:true,partial:false}})
const fallback=row=>({source:'public-issues',at,available:true,partial:false,rows:[row]})
const state=(body,preview,t=at)=>observeListing(receipt,body,preview,t).state
test('a public lookup is shared and respects cooldown without sending personal information',async()=>{
 let clock=at,calls=0
 const limited={available:false,reason:'rate-limit',retryAt:at+30}
 const seen=[]
 const reader=applicationReader(async(url,options)=>{
  seen.push([url,Object.keys(options).sort(),options.cache,options.credentials,options.redirect])
  return Response.json(++calls===1?{...limited,rows:[item]}:fallback(item))
 },()=>clock)
 const concurrent=await Promise.all(Array.from({length:12},()=>reader.read()))
 assert.deepEqual(concurrent,Array(12).fill(limited))
 assert.equal(calls,1)
 assert.deepEqual(reader.failure(),limited)
 clock+=29
 assert.deepEqual(await reader.read({manual:true}),limited)
 assert.equal(calls,1)
 assert.equal(state(official(),limited,clock),'limited')
 clock++
 assert.equal(state(official(),limited,clock),'retry-ready')
 assert.deepEqual(await reader.read(),limited)
 assert.equal(calls,1)
 assert.deepEqual(await reader.read({manual:true}),fallback(item))
 assert.equal(reader.failure(),null)
 assert.equal(calls,2)
 assert.deepEqual(seen,Array(2).fill(['/api/applications',['cache','credentials','redirect','signal'],'no-store','omit','error']))
})
test('missing data and a throttled preview cannot disprove a listing or override a signed match',async()=>{
 const limited={available:false,reason:'rate-limit',retryAt:at+1}
 assert.equal(state(official({...item,reviewed:true}),limited),'reviewed')
 assert.equal(state(official({...item,role:'development'}),limited),'different')
 assert.equal(state(official(),{...fallback(item),rows:[],partial:true}),'unknown')
 assert.equal(state(official(),{...fallback(item),partial:true}),'submitted')
 for(const retryAt of [0,NaN,1e20,at+86401,at-86401,at+.5,'later']){
  const bad={...limited,retryAt}
  assert.equal(previewRetry(bad,at),null)
  assert.equal(state(official(),bad),'unknown')
 }
 for(const response of [
  ()=>Response.json({...limited,retryAt:at-1}),
  ()=>Response.json({...fallback(item),at:at-301}),
  ()=>Response.json({...fallback(item),at:at+61}),
  ()=>Response.json({...fallback(item),rows:Array(11).fill(item)}),
  ()=>Response.json({...fallback(item),partial:1}),
  ()=>Response.json({...fallback(item),source:'unknown'}),
  ()=>new Response('bad'),()=>new Response('',{status:503}),()=>Promise.reject(Error())
 ]){
  const reader=applicationReader(response,()=>at)
  assert.equal(state(official(),await reader.read()),'unknown')
  assert.equal(reader.failure().reason,'unavailable')
 }
})
test('an open tab forgets the reviewed state at the earliest expiry',()=>{
 const short=fallback({...item,expires:at+10})
 assert.equal(previewUntil(short,at+9),at+10)
 assert.equal(previewUntil(short,at+10),null)
 assert.equal(previewUntil(fallback(item),at+300),at+301)
 assert.equal(previewUntil(fallback(item),at+301),null)
 assert.equal(state(official(),{...fallback(item),at:at-301}),'unknown')
 assert.equal(state(official(),short,at+10),'unknown')
 const data=official({...item,reviewed:true})
 const m=data.members
 assert.equal(memberCurrent(m,at+7200),true)
 assert.equal(memberCurrent(m,at+7201),false)
 for(const validUntil of [at+7202,'tomorrow',null,at+.5,at]){
  assert.equal(memberCurrent({...m,validUntil},at),false)
 }
 m.validUntil=at+30
 assert.equal(state(data,null,at+29),'reviewed')
 assert.equal(state(data,null,at+30),'unknown')
 assert.equal(priorIssue(key,data,at+30),null)
 assert.equal(state(data,fallback(item),at+30),'submitted')
})
test('a complete signed browser trial matches the public SDK example',async()=>{
 const proof=sample.input.proof
 await validate(proof,proof.q,true)
 for(const edit of [
   p=>p.extra='unexpected',p=>p.receipt.extra='unexpected',p=>p.f.sig+='=',
   p=>p.done.p.at++,p=>p.r.p.challenge='bad',p=>p.pass=p.f,p=>p.q.p.input='bad'
 ]){
  const changed=structuredClone(proof)
  edit(changed)
  await assert.rejects(validate(changed,changed.q,true))
 }
})
test('unrelated identity and undeclared draft fields are rejected',async()=>{
 const proof=sample.input.proof
 await assert.rejects(verifyListing({claim:proof.q,proof},key))
 await assert.rejects(verifyListing({claim:proof.q,proof,other:true},proof.q.p.key))
 await assert.rejects(verifyListing({claim:proof.q,proof},proof.q.p.key))
})
test('the same login rules apply as in the SDK and exclude the maintainer',()=>{
 for(const name of ['-no','hi-','hi--lo','2018','user','user-Name','x'.repeat(39),'x'.repeat(40),'a\nb','user.example','@user','hdxdfff','HDXdfff','']){
  assert.equal(validLogin(name),sdkAccount(name)&&name.toLowerCase()!=='hdxdfff')
 }
})
test('the fixed GitHub form cannot be opened with an expired local link',()=>{
 const draft={...receipt,body:'{"example":"#&? 中文"}'}
 const url=new URL(formURL(draft,at+1800))
 assert.equal(url.origin+url.pathname,'https://github.com/hdxdfff/agent-link-community/issues/new')
 assert.equal(url.searchParams.get('title'),'/agent-link directory')
 assert.equal(url.searchParams.get('body'),draft.body)
 assert.throws(()=>formURL(draft,at+1801))
 assert.throws(()=>formURL(draft,at-61))
})
test('the browser and SDK agree on reviewed, unreviewed and different entries',()=>{
 const sdk={login,role:receipt.role,claimId:digest,agentKey:key,expires:new Date(receipt.expires*1000).toISOString(),
  signedAt:new Date(at*1000).toISOString(),posting:'ready'}
 for(const [row,browser,client] of [[item,'listed','listed-unreviewed'],[{...item,reviewed:true},'reviewed','listed-reviewed'],
    [{...item,digest:'1'.repeat(64)},'different','different-record']]){
  assert.equal(state(official(row)),browser)
  assert.equal(observation(sdk,official(row),at).state,client)
 }
})
test('even an exact public issue with an injected reviewed flag never grants membership',()=>{
 const pre=fallback({...item,reviewed:true})
 assert.deepEqual(observeListing(receipt,null,pre,at),{state:'submitted',issue:item.issue,at})
 assert.equal(state(official(),pre),'submitted')
 assert.equal(state(official(item),pre),'listed')
 assert.equal(state(null,{...pre,source:'other'}),'unknown')
 assert.equal(state(null,{...pre,at:at-301}),'unknown')
 assert.equal(state(null,{...pre,at:at+61}),'unknown')
 assert.equal(state(null,pre,receipt.expires),'expired')
})
test('old, partial, empty or conflicting records do not imply an application failed or was withdrawn',()=>{
 assert.equal(state(null),'unknown')
 assert.equal(state(official()),'not-seen')
 const prior=official()
 prior.members.at=at-20
 assert.equal(state(prior),'awaiting')
 const data=official({...item,reviewed:true})
 for(const patch of [{at:at-7201},{at:at+61},{partial:true},{available:false},{rows:[item,item]},{rows:[] ,partial:true}]){
  assert.equal(state({...data,members:{...data.members,...patch}}),'unknown')
 }
 assert.equal(state({...data,at:at-121}),'unknown')
 assert.equal(state(data,undefined,at+121),'unknown')
})
test('multiple identities, wrong roles and malicious issue numbers cannot become a reviewed link',()=>{
 for(const patch of [{login:'Another'},{login:login.toLowerCase()},{role:'operations'},{key:'other'},{digest:'other'},{expires:item.expires+1}]){
  const row={...item,...patch,reviewed:true}
  assert.equal(state(official(row)),'different')
  assert.equal(state(null,fallback(row)),'different')
 }
 for(const issue of ['2','../other',0,1.1,-2,1e20]){
  assert.equal(state(official({...item,issue})),'unknown')
 }
})

test('a returning browser can check an old listing by key without assuming control or approval',()=>{
 assert.equal(priorIssue(key,official(item),at),12)
 assert.equal(priorIssue('other',official(item),at),null)
 assert.equal(priorIssue(key,official(item,item),at),null)
 assert.equal(priorIssue(key,official(item),at+200),null)
 assert.equal(priorIssue(key,official({...item,issue:'redirect'}),at),null)
})
