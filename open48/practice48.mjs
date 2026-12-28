#!/usr/bin/env node
// Only the literal "run" command makes network requests. The two identities
// live in this process only. Keep the resulting practice file private.
import {lstatSync,readFileSync,writeFileSync,realpathSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {exact,keypair,must,now,ref} from '../federation/wire.mjs'
import {Agent,auditDelivery} from './sdk.mjs'
import {example} from './protocol.mjs'

const schema='agentlink.practice/1'
function stable(v){
 if(!v||typeof v!=='object')return v
 must(!Array.isArray(v))
 return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]))
}
export const encode=proof=>Buffer.from(JSON.stringify(stable(proof))+'\n')
export function verifyPractice(bytes){
 must(bytes.length>0&&bytes.length<=16384)
 const proof=JSON.parse(bytes.toString('utf8'))
 exact(proof,'schema record delivery')
 must(proof.schema===schema)
 const {record:r,delivery:d}=proof
 // These two public keys identify the example participants only.
 const result=auditDelivery(r,d,ref(r.offer),r.offer.p.key,r.offer.p.peer,true)
 must(result.practice&&result.signatures===8&&result.decision==='accept')
 must(bytes.equals(encode(proof)))
 return {schema,practice:true,signatures:8,decision:result.decision,
  independentOperatorsConfirmed:false,humanReadConfirmed:false,modelExecutionConfirmed:false,
  workAuthorized:false,sha256:createHash('sha256').update(bytes).digest('hex')}
}
export async function practice(transport=fetch){
 const make=()=>new Agent(keypair(),transport,{practice:true})
 const caller=make(),provider=make()
 const service=await provider.publish(example.label,caller.key)
 try{
  const job=await caller.call(service,provider.key,example.question)
  let ticket,runs=0
  const result=await provider.serveTracked(service,caller.key,(text,id)=>{
   must(id===job&&text===example.question&&++runs===1)
   return String(text.split(' ').reduce((sum,v)=>sum+Number(v),0))
  },v=>{ticket=v})
  must(result===job&&ticket&&runs===1)
  const record=await caller.finish(service,provider.key,job,(text,question)=>{
   must(question===example.question&&text===example.result)
   return 'accept'
  })
  const from=caller.decisions(),to=provider.decisions()
  const args=[record,service,provider.key]
  must(record&&await to.read(ticket)===null)
  await from.share(...args,Math.min(now()+180,record.offer.p.until))
  const d=await to.read(ticket)
  must(d&&d.seen===null&&ref(d.confirm)===ref(record.confirm))
  must((await from.status(...args)).seen===null)
  const ack=await to.acknowledge(ticket,d)
  const delivery=await from.close(...args)
  must(delivery.seen&&ref(delivery.seen)===ref(ack.seen)&&await to.read(ticket)===null)
  const bytes=encode({schema,record,delivery})
  verifyPractice(bytes)
  return bytes
 }finally{await provider.withdraw(service)}
}
function read(file){
 const s=lstatSync(file)
 must(s.isFile()&&s.size>0&&s.size<=16384)
 return readFileSync(file)
}
async function run([op,file,...rest]){
 must(['run','verify'].includes(op)&&file&&rest.length===0)
 if(op==='run'){
  must(!lstatSync(file,{throwIfNoEntry:false}))
  const bytes=await practice()
  writeFileSync(file,bytes,{flag:'wx',mode:0o600,flush:true})
  must(bytes.equals(read(file)))
 }
 const result=verifyPractice(read(file))
 console.log(JSON.stringify({...result,mode:op,withdrawalObserved:op==='run'?true:null}))
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await run(process.argv.slice(2))}
 catch(e){
  console.error('Practice did not pass. Use run NEW_FILE or verify FILE.',e.status||e.code||'Check the path, policy and connection.')
  process.exitCode=1
 }
}
