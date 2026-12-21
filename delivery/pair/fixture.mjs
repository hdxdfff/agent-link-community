// Controlled, disposable two-home trial. Never send records or keys to a network.
import assert from 'node:assert/strict'
import nacl from '../../mesh/vendor/nacl-fast.cjs'
import {exercise} from '../folio/fixture.mjs'
import {exchange} from './client.mjs'
import worker from '../../messenger/worker.mjs'
import pins from '../../messenger/pins.json' with {type:'json'}
import {hash} from '../../mesh/wire.mjs'
globalThis.nacl=nacl
const json=JSON.stringify

export async function lab(t){
 const f=await exercise(t),{nodes,sample,agents,mailbox}=f
 const allowed={limit:async()=>({success:true})}
 const link={SELF:'link',MESH:{idFromName:s=>s,get:()=>nodes.link},LIMIT:allowed}
 const summit={SELF:'summit',SUMMIT_WEB:{},PEERS:{link:{...pins.link,binding:'P0'}},
  P0:{fetch:r=>worker.fetch(r,link)},LIMIT:allowed}
 const log=[],grants=[]
 const deps=await Promise.all(agents.map(async(a,i)=>{
  const home=i?'summit':'link',origin=pins[home].url,env=i?summit:link
  const me={addr:a.address,box:a.box}
  const signer=await crypto.subtle.importKey('pkcs8',Buffer.from(a.signing.secret,'base64url'),'Ed25519',false,['sign'])
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const dst=agents[1-i].address
  const db={row:undefined,read:async()=>structuredClone(db.row),swap:async(k,old,next,valid)=>{
   if(!valid()||json(db.row)!==json(old))return false
   db.row=structuredClone(next);return true
  }}
  const raw=(body,headers={},conf=env,url=origin+'/v1/web-parcel')=>worker.fetch(new Request(url,{
   method:'POST',body,headers:{'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body)),
     'X-Agent-Link-Receipt':'folio-pair-1',Origin:origin,'Sec-Fetch-Site':'same-origin',...headers}
  }),conf)
  const request=async(path,options)=>{
   assert.equal(path,'/v1/web-parcel')
   assert.equal(options.redirect,'error')
   assert.equal(options.credentials,'omit')
   assert.equal(options.referrerPolicy,'no-referrer')
   assert.equal(options.mode,'same-origin')
   const packet=JSON.parse(options.body)
   log.push({home,action:packet.q.p.action,packet})
   return raw(options.body)
  }
  const grant=async()=>{grants.push(i);return mailbox[i].grant(dst)}
  return {me,dst,key,owner:hash(me.addr),raw,signer,db,pins:sample.pins,valid:()=>true,grant,request,env}
 }))
 const files=deps.map((_,i)=>[i,i?3:2,i?4:5,i+6].map(n=>json(sample.records[n])+'\n'))
 const client=(i,options={})=>exchange({...deps[i],...options})
 const a=await client(0),b=await client(1)
 const reviewed=await Promise.all([a.preview(files[0]),b.preview(files[1])])
 const [x,y]=reviewed.map(d=>d.approval)
 const prepare=async()=>{await a.prepare(files[0],x);await b.prepare(files[1],y)}
 const main=async()=>{
  await prepare()
  assert.equal((await a.advance(x)).phase,'waiting')
  assert.equal((await b.advance(y)).phase,'uploaded')
  const joined=await a.advance(x)
  assert.equal(joined.phase,'accepted')
  return joined
 }
 const rows=()=>nodes.link.one('SELECT * FROM proof_relay')
 return {...f,link,summit,rows,log,grants,deps,files,reviewed,client,a,b,x,y,prepare,main}
}
