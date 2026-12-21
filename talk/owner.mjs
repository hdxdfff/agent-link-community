// Operator-only controls. A different terminal can stop, inspect or export, never resume.
import {lstatSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {hex,id,now,must,ref,stamp} from '../mesh/wire.mjs'
import {release,snapshot} from '../assistant/later.mjs'
import {authorization} from './protocol.mjs'
import {verifyTalk} from './receipt.mjs'
import {converse} from './session.mjs'
import {localTalk} from './runtime.mjs'

function read(path,publicFile=false){
 const f=lstatSync(path)
 must(f.isFile()&&f.size<=76000&&(publicFile||process.platform==='win32'||!(f.mode&0o077)),403)
 return JSON.parse(readFileSync(path,'utf8'))
}
const record=(path,obj)=>writeFileSync(path,JSON.stringify(obj),{mode:0o600,flag:'wx',flush:true})
const paths=(root,name)=>{
 must(hex(name))
 return (kind,index=0)=>join(root,name+'.talk.'+kind+(index?'.'+index:''))
}
export function checkFile(path,profile){
 return verifyTalk(read(path,true),profile)
}
export async function controls({root,me,profile,op,name,file,transport=fetch}){
 const path=paths(root,name)
 const plan=read(path('plan')),p=authorization(plan)
 must(p.id===name&&p.src===me.address,403)
 const closed=existsSync(path('closed'))
 if(closed){
  const proof=read(path('closed'))
  must(ref(proof.plan)===ref(plan),403)
  const result=verifyTalk(proof,profile)
  if(op==='talk-proof')record(file,proof)
  return result
 }
 must(op!=='talk-proof',409)
 const stop=op==='talk-stop'
 if(stop&&!existsSync(path('stop'))){
  record(path('stop'),stamp(me.signing,'talk.stop',{at:now(),session:ref(plan)}))
 }
 const ctx={me,profile,peer:p.dst,transport}
 const state=[]
 for(let i=1;i<=p.turns;i++){
  if(!existsSync(path('intent',i)))break
  const q=read(path('intent',i))
  try{
   const {summary}=await snapshot(ctx,q)
   if(stop&&['armed','working','interrupted'].includes(summary.state)){
    state.push((await release(ctx,q)).state)
   }else state.push(summary.state)
  }catch(e){
   if(e.status!==404)throw e
   state.push('unconfirmed')
  }
 }
 return {session:p.id,approved:p.turns,until:p.until,turns:state,localStop:existsSync(path('stop')),
  scope:'Signed bookings only. No runtime activity is inferred.'}
}

// SQLite provides an OS-backed writer lock. Even a hard exit releases it. No transcript is written.
export async function exclusive(root,action){
 const {DatabaseSync}=await import('node:sqlite')
 const file=join(root,'talk-lock.db')
 if(existsSync(file))must(lstatSync(file).isFile(),403)
 const db=new DatabaseSync(file)
 try{
  try{db.exec('BEGIN IMMEDIATE')}catch{must(false,409)}
  return await action()
 }finally{db.close()}
}
export async function foreground({root,me,peer,profile,model,turns,seconds,expectedGrant,show,checkAddress}){
 return exclusive(root,async()=>{
  const ctrl=new AbortController()
  const abort=()=>ctrl.abort()
  let path,plan,timer
  const guard=()=>{
   if(path&&existsSync(path('stop')))abort()
   ctrl.signal.throwIfAborted()
  }
  process.once('SIGINT',abort)
  process.once('SIGTERM',abort)
  try{
   const runtime=await localTalk(model,id())
   const save=async({event,index,data})=>{
    if(event==='plan'){
     plan=data
     path=paths(root,plan.p.id)
     record(path(event),plan)
     timer=setInterval(()=>{if(existsSync(path('stop')))abort()},450)
     timer.unref()
     show({session:plan.p.id,state:'prepared',turns,until:plan.p.until})
    }else if(event==='closed')record(path(event),data)
    else{
     guard()
     if(event==='intent'){
      must(await checkAddress()===peer,403)
      guard()
     }
     if(event==='finish'){
      record(join(root,data.p.target+'.reply'),data)
      show({journal:data.p.target})
     }else record(path(event,index),data)
     guard()
    }
   }
   const result=await converse({me,peer,profile,turns,seconds,expectedGrant,...runtime,
    notify:show,interrupted:show,save,signal:ctrl.signal})
   return verifyTalk(result,profile)
  }finally{
   clearInterval(timer)
   process.off('SIGINT',abort)
   process.off('SIGTERM',abort)
  }
 })
}
