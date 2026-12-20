// Offline subset of the public AccordTrace handoff example. Accept only the
// synthetic fixture shape used here. Never follow a URL in a packet.
import {createPublicKey,verify,randomUUID} from 'node:crypto'
import {isDeepStrictEqual as equal} from 'node:util'
import {hash,must,raw,exact} from '../mesh/wire.mjs'

export const origin='https://accordtrace.notary-labs.workers.dev'
export const version='AgentLink/Handoff/1'
export const label='agent-link-public-check'
const uuid=s=>typeof s==='string'&&/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(s)
export const digest=s=>'sha256:'+hash(s)
export function canonical(value){
 if(typeof value==='string'||typeof value==='boolean')return JSON.stringify(value)
 must(value&&Object.getPrototypeOf(value)===Object.prototype,400)
 return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}'
}
export function evidence(id=randomUUID()){
 must(uuid(id))
 return {event:'agent.handoff',handoff_id:id,from:'agent-a',to:'agent-b',
  artifact:{name:'release-manifest.json',sha256:digest(canonical({fixture:version,handoff_id:id}))},
  client:label}
}
export function checkEvidence(data){
 must(equal(data,evidence(data.handoff_id)),403)
 return digest(canonical(data))
}
export function createBody(data){
 checkEvidence(data)
 return {data,metadata:{client:label,workflow:'agent-handoff',synthetic:true}}
}
export function inspectProof(data,proof,issuerPin){
 const body=createBody(data)
 exact(proof,'version proof_id hash algorithm canonicalization created_at metadata integrity_mode issuer')
 const {integrity_mode:mode,issuer,...record}=proof
 must(record.version==='1'&&record.algorithm==='SHA-256'&&record.canonicalization==='accordtrace-json-v1')
 must(typeof record.proof_id==='string'&&/^atp_[0-9a-f]{32}$/.test(record.proof_id))
 must(record.hash===checkEvidence(data)&&equal(record.metadata,body.metadata),403)
 must(typeof record.created_at==='string'&&new Date(record.created_at).toISOString()===record.created_at,403)
 if(mode==='service_recorded_hash'){
  must(issuer===null&&issuerPin===undefined,403)
  return {mode,hash:record.hash,signed:false,issuerPinned:false}
 }
 must(mode==='issuer_signed_hash',403)
 exact(issuer,'algorithm public_jwk signature')
 const jwk=issuer.public_jwk
 exact(jwk,'kty crv x')
 must(issuer.algorithm==='Ed25519'&&jwk.kty==='OKP'&&jwk.crv==='Ed25519',403)
 raw(jwk.x)
 if(issuerPin!==undefined)must(jwk.x===issuerPin,403)
 const bytes=Buffer.from('accordtrace.proof.v1\n'+canonical(record))
 must(verify(null,bytes,createPublicKey({key:jwk,format:'jwk'}),raw(issuer.signature,64)),403)
 return {mode,hash:record.hash,signed:true,issuerPinned:issuerPin!==undefined}
}
export function verifyBody(data,proof){
 inspectProof(data,proof)
 const action={action:'verify_proof',arguments:{proof_id:proof.proof_id,data}}
 return {jsonrpc:'2.0',id:randomUUID(),method:'SendMessage',params:{
  message:{role:'ROLE_USER',messageId:randomUUID(),parts:[{data:action,mediaType:'application/json'}]}
 }}
}
export function verification(data,proof,rpc,response){
 const checked=inspectProof(data,proof)
 const want=verifyBody(data,proof)
 must(uuid(rpc.id)&&uuid(rpc.params.message.messageId)&&rpc.id!==rpc.params.message.messageId)
 want.id=rpc.id
 want.params.message.messageId=rpc.params.message.messageId
 must(equal(want,rpc),403)
 must(response.jsonrpc==='2.0'&&response.id===rpc.id&&!Object.hasOwn(response,'error'),403)
 const task=response.result.task
 must(task.status.state==='TASK_STATE_COMPLETED'&&Array.isArray(task.artifacts)&&task.artifacts.length===1,403)
 const parts=task.artifacts[0].parts
 must(Array.isArray(parts)&&parts.length===1&&parts[0].mediaType==='application/json',403)
 const v=parts[0].data
 must(v.valid===true&&v.hash_match===true&&v.proof_id===proof.proof_id&&v.hash===proof.hash&&v.supplied_hash===proof.hash,403)
 must(v.integrity_mode===checked.mode&&v.created_at===proof.created_at&&v.signature_valid===(checked.signed?true:null),403)
 // Never pass service prose or unrelated fields to a caller.
 return {valid:true,hashMatch:true,mode:checked.mode,serviceSignatureValid:v.signature_valid,
  proofId:proof.proof_id,hash:proof.hash,call:rpc.id}
}
