// This is a fixed two-checksum experiment, with no general-purpose message or command field.
import {createHash, createPublicKey, sign, verify} from 'node:crypto'
import {Buffer} from 'node:buffer'

export const profiles=Object.freeze({
 AL:Object.freeze({to:'AF',value:'al-to-af-01'}),
 AF:Object.freeze({to:'AL',value:'af-to-al-01'})
})
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s)
export function expect(ok,code=400){
 if(!ok)throw Object.assign(new Error('Trial rejected ('+code+')'),{status:code})
}
export function publicKey(s){
 expect(hex(s,64)&&!/^0+$/.test(s))
 return createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:Buffer.from(s,'hex').toString('base64url')},format:'jwk'})
}
export function signingPin(k){
 return Buffer.from(createPublicKey(k).export({format:'jwk'}).x,'base64url').toString('hex')
}
export const sha256=b=>createHash('sha256').update(b).digest('hex')
export function preimage(from,id,result=false){
 expect(Object.hasOwn(profiles,from)&&hex(id,32)&&typeof result==='boolean')
 const {to,value}=profiles[from]
 return Buffer.from(['AL-AFBP-1',result?'result':'request',id,result?to:from,result?from:to,
  result?sha256(value):value,''].join('\n'),'ascii')
}
export function envelope(key,from,id,result=false){
 const p=preimage(from,id,result)
 return Buffer.concat([p,Buffer.from(sign(null,p,key).toString('hex')+'\n')])
}
export function check(input,pin,from,id,result=false){
 expect(input instanceof Uint8Array)
 const raw=Buffer.from(input),p=preimage(from,id,result)
 expect(raw.length===p.length+129&&raw.subarray(0,p.length).equals(p)&&raw.at(-1)===10)
 const sig=raw.subarray(p.length,-1).toString('latin1')
 expect(hex(sig,128)&&verify(null,p,publicKey(pin),Buffer.from(sig,'hex')),403)
 return sha256(raw)
}
export function validate(plan){
 expect(plan&&typeof plan==='object')
 for(const a of ['AL','AF']){
  expect(hex(plan[a]?.id,32))
  publicKey(plan[a]?.pin)
 }
 expect(plan.AL.pin!==plan.AF.pin&&plan.AL.id!==plan.AF.id)
 expect(Number.isSafeInteger(plan.start)&&Number.isSafeInteger(plan.end)&&plan.start>0&&
  plan.end>plan.start&&plan.end-plan.start<=24*60*60)
}
export function within(plan,now){
 validate(plan)
 expect(Number.isSafeInteger(now)&&now>=plan.start&&now<plan.end,410)
}
export function inspectPair(plan,from,request,first,second){
 validate(plan)
 expect(Object.hasOwn(profiles,from))
 const {pin,id}=plan[from],peer=plan[profiles[from].to].pin
 check(request,pin,from,id)
 const resultHash=check(first,peer,from,id,true)
 check(second,peer,from,id,true)
 expect(Buffer.from(first).equals(Buffer.from(second)),409)
 return {id,resultHash,verified:[true,true],identical:true}
}
// Only the owner of the responder can attest to a local execution count.
// Call inside one serialized, durable transaction. Return bytes after commit.
export function accept(plan,side,key,input,prior,now){
 within(plan,now)
 expect(Object.hasOwn(profiles,side)&&signingPin(key)===plan[side].pin,403)
 const from=profiles[side].to,{pin,id}=plan[from]
 const req=check(input,pin,from,id)
 if(prior){
  expect(prior.req===req&&prior.runs===1,409)
  expect(prior.calls===1,429)
  return {...prior,calls:2}
 }
 const body=envelope(key,from,id,true)
 return {req,calls:1,runs:1,body:body.toString('ascii'),resultHash:sha256(body)}
}
