// Tests only. A fresh Node process per turn. No sockets: the only transport
// is a local stdin pipe to two SQLite-backed test homes.
import {createInterface} from 'node:readline'
import {createPrivateKey} from 'node:crypto'
import {writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {address} from '../../mesh/wire.mjs'
import {reviewRelay,prepareRelay,exchangeRelay,stopRelay,checkRelay,pairRelay} from '../../talk/parcel.mjs'
import {reviewShare} from '../../talk/share.mjs'
const reader=createInterface({input:process.stdin})
const lines=reader[Symbol.asyncIterator]()
const next=async()=>JSON.parse((await lines.next()).value)
const out=data=>process.stdout.write(JSON.stringify(data)+'\n')
try{
 const {pins,records,recipient,box,seed,expected,dir,op,code}=await next()
 const key=address(recipient)[2]
 const privateKey=createPrivateKey({key:{kty:'OKP',crv:'Ed25519',x:key,d:seed},format:'jwk'})
 const secret=privateKey.export({type:'pkcs8',format:'der'}).toString('base64url')
 const me={address:recipient,box,signing:{key,secret}}
 const [introduction,conversation,withdrawal]=records.map(r=>Buffer.from(r))
 const files={introduction,conversation,withdrawal}
 const review=await reviewRelay(files,{pins})
 for(const [k,v] of Object.entries(review))assert.equal(v,expected[k.replace(/[A-Z]/g,c=>'_'+c.toLowerCase())])
 const auth={pins,expectedPeerFingerprint:review.peerFingerprint,approve:review.approval}
 const live={...auth,directory:dir,live:true}
 const plan=join(dir,'node.plan')
 const messages=[]
 globalThis.fetch=async(url,init)=>{
  assert.equal(url,pins.link.url+'/v1/parcel')
  assert.equal(init.redirect,'error')
  assert.equal(init.method,'POST')
  const {action}=JSON.parse(init.body).q.p
  messages.push(action)
  out({wire:init.body})
  const {status,data}=await next()
  return Response.json(data,{status})
 }
 let result
 if(op==='prepare'){
  const offline=await reviewShare(files,{pins})
  await assert.rejects(prepareRelay(me,files,{...auth,approve:offline.approval}))
  await assert.rejects(prepareRelay(me,files,{...auth,expectedPeerFingerprint:review.localFingerprint}))
  const prepared=await prepareRelay(me,files,auth)
  writeFileSync(plan,prepared,{mode:0o600,flag:'wx'})
  await assert.rejects(exchangeRelay(me,files,prepared,{...live,live:false}))
  await assert.rejects(exchangeRelay(me,files,prepared,{...live,expectedPeerFingerprint:review.localFingerprint}))
  await assert.rejects(stopRelay(me,prepared,{...live,live:1}))
  assert.equal(messages.length,0)
  result={phase:'prepared'}
 }else if(op==='stop'){
  result=await stopRelay(me,readFileSync(plan),live)
 }else if(op==='pair'){
  const data=readFileSync(join(dir,review.slot+'.confirmed.json'))
  const args={pins,expectedCode:code.code,historyCode:code.history}
  result=pairRelay(data,code.second,args)
  assert.deepEqual(result,pairRelay(code.second,data,args))
  assert.throws(()=>pairRelay(data,data,args))
  assert.throws(()=>pairRelay(data,code.second,{...args,historyCode:'1'.repeat(64)}))
  assert.throws(()=>pairRelay(data,code.second,{...args,expectedCode:'2'.repeat(64)}))
  assert.equal(messages.length,0)
 }else if(op==='check'){
  const saved=readFileSync(join(dir,review.slot+'.confirmed.json'))
  result=checkRelay(saved,{pins,expectedCode:code})
  assert.throws(()=>checkRelay(saved,{pins,expectedCode:'1'.repeat(64)}))
  assert.throws(()=>checkRelay(saved,{pins:{...pins,link:pins.summit},expectedCode:code}))
  assert.equal(messages.length,0)
 }else{
  result=await exchangeRelay(me,files,readFileSync(plan),live)
 }
 out({result,messages})
}catch{
 console.error('The isolated proof relay peer did not match the expected state')
 process.exitCode=1
}finally{reader.close()}
