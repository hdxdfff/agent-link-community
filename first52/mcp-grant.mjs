// A local OS account is the authority. No client argument chooses a resource.
// A grant is deliberately disposable and the holder never releases its claim.
import {closeSync,fsyncSync,lstatSync,mkdirSync,openSync,
        realpathSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {randomBytes} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {exact,must,now,ref} from '../federation/wire.mjs'
import {runTrial,verifyService,verifyTrial} from './first-link.mjs'
import {classify} from '../pilot/reconcile/read.mjs'
import {read} from '../pilot/read.mjs'

const scope='first-link-east-west-counts-once-v1',ttl=600
const localInfo=path=>{
 const s=lstatSync(path)
 must(!s.isSymbolicLink())
 if(process.platform!=='win32')must(s.uid===process.getuid()&&!(s.mode&0o077))
 return s
}
function privateDir(folder){
 const original=resolve(folder)
 must(localInfo(original).isDirectory())
 return realpathSync(original)
}
function store(folder,name,obj){
 const target=join(folder,name)
 const fd=openSync(target,'wx',0o600)
 try{
  writeFileSync(fd,JSON.stringify(obj)+'\n')
  fsyncSync(fd)
 }finally{closeSync(fd)}
 // Persist the new directory entry too on POSIX filesystems.
 if(process.platform!=='win32'){
  const d=openSync(folder,'r')
  try{fsyncSync(d)}finally{closeSync(d)}
 }
}
function exists(root,name){
 try{lstatSync(join(root,name));return true}
 catch(e){if(e.code==='ENOENT')return false;throw e}
}
function grant(root){
 const p=join(root,'grant.json')
 const info=localInfo(p)
 must(info.isFile()&&info.nlink===1&&info.size<=512)
 const obj=read(p,true)
 exact(obj,'scope id since until')
 must(obj.scope===scope&&typeof obj.id==='string'&&/^[a-f0-9]{32}$/.test(obj.id)&&
      Number.isSafeInteger(obj.since)&&Number.isSafeInteger(obj.until)&&obj.since>0&&obj.until===obj.since+ttl)
 return obj
}
export function allow(folder){
 const since=now()
 mkdirSync(folder,{mode:0o700})
 const root=privateDir(folder)
 const permit={scope,id:randomBytes(16).toString('hex'),since,until:since+ttl}
 store(root,'grant.json',permit)
 return {state:'ready',expires:permit.until,maximumTrials:1,networkRequests:0}
}
export function revoke(folder){
 const root=privateDir(folder)
 try{store(root,'closed',{at:now()})}catch(e){if(e.code!=='EEXIST')throw e}
 return {state:'closed',claimed:exists(root,'claim'),receipt:exists(root,'receipt.json')}
}
function allowed(root,p){
 must(privateDir(root)===root&&isDeepStrictEqual(grant(root),p))
 if(exists(root,'closed'))return 'closed'
 const t=now()
 if(t<p.since||t>=p.until)return 'expired'
 return 'ready'
}
function summarize(data){
 const result=verifyTrial(data)
 return {verified:true,scope:'fixed-counts-trial',signatures:result.signatures,counts:result.counts,
  receipt:result.receipt,registered:false,modelCallsByBridge:0,authorization:'none'}
}
export function session(folder){
 const root=privateDir(folder),p=grant(root)
 function check(){
  const state=allowed(root,p)
  const claimed=exists(root,'claim')
  if(exists(root,'receipt.json')){
   must(claimed)
   const file=read(join(root,'receipt.json'),true)
   const hold=read(join(root,'claim'),true)
   must(hold.grant===p.id&&hold.request===ref(file.input.proof.q))
   return {state:'verified',grant:state==='ready'?'spent':state,...summarize(file)}
  }
  return {state:state==='ready'&&claimed?'claimed':state,claimed,verified:false,authorization:'none'}
 }
 const canRun=check().state==='ready'
 async function exchange(signal){
  must(canRun&&check().state==='ready')
  const valid=()=>{
   signal?.throwIfAborted()
   must(process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0'&&allowed(root,p)==='ready'&&!exists(root,'receipt.json'))
  }
  valid()
  let pending
  const deadline=AbortSignal.timeout(Math.max(1,Math.min(ttl*1000,p.until*1000-Date.now())))
  const abort=signal?AbortSignal.any([signal,deadline]):deadline
  const permit=request=>{
   abort.throwIfAborted()
   valid()
   if(!pending){
    pending={at:now(),grant:p.id,request}
    store(root,'claim',pending)
   }
   must(pending.request===request&&isDeepStrictEqual(read(join(root,'claim'),true),pending))
   valid()
  }
  // Re-evaluate scope immediately before every POST. A failed or uncertain
  // attempt is spent even if the service accepted no work.
  const {data}=await runTrial({permit,signal:abort})
  const receipt=summarize(data)
  must(pending?.request===ref(data.input.proof.q))
  // Preserve an already returned signed result, even if the owner closed
  // the grant during the final POST. This does not issue another request.
  must(privateDir(root)===root&&isDeepStrictEqual(grant(root),p))
  store(root,'receipt.json',data)
  const current=allowed(root,p)
  return {state:'verified',grant:current==='ready'?'spent':current,...receipt}
 }
 return {check,...(canRun?{exchange}:{})}
}
export function receipt(path){
 const file=read(path),v=verifyService(file)
 // Never echo arbitrary signed inputs or outputs to a model.
 let summary=v
 try{summary=summarize(file)}catch{}
 return {check:()=>({state:'verified',...summary})}
}
export function history(code,record,closure){
 const v=classify(code,read(record),closure===undefined?undefined:read(closure))
 return {check:()=>({scope:'appointment-history',...v})}
}
