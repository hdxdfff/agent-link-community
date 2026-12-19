import {setTimeout as sleep} from 'node:timers/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {home,must,now} from '../mesh/wire.mjs'
import {pairing,audit,windowSeconds} from './evidence.mjs'
import {approval,participant} from './session.mjs'
import {create,openTrial,readJson} from './files.mjs'
import {preflight} from './preflight.mjs'

const [op,path,arg,extra,pinFile]=process.argv.slice(2)
const profile=file=>readJson(file||fileURLToPath(new URL('../messenger/pins.json',import.meta.url)),65536)
const say=x=>console.log(JSON.stringify(x,null,2))
const guide='node joint/cli.mjs init NEW_DIR NODE [PINS.json] | review DIR PEER | run DIR TRIAL | resume DIR | close DIR | status DIR | verify PROOF.json ADDRESS_A ADDRESS_B [PINS.json]'
const hasArgs=n=>process.argv.length===n+2
let phase='input'
async function main(){
 if(!op||op==='help')return console.log(guide)
 must(path&&['init','review','run','resume','close','status','verify'].includes(op))
 if(op==='verify'){
  must(hasArgs(4)||hasArgs(5))
  const pair=pairing(profile(pinFile),arg,extra)
  const receipt=audit(pair,readJson(path,12000))
  return say({verified:true,offline:true,...receipt})
 }
 const folder=resolve(path)
 phase='local identity'
 if(op==='init'){
  must(hasArgs(3)||hasArgs(4))
  const address=create(folder,arg,profile(extra))
  return say({address,next:'Share only this public trial address with the consenting peer. Keep the folder private.'})
 }
 const store=openTrial(folder)
 try{
  const {me,pins,read,save,has}=store
  if(op==='review'){
   must(hasArgs(3)&&!has('journal.json'))
   const pair=pairing(pins,me.address,arg)
   if(has('review.json'))must(read('review.json').trial===pair.trial)
   else save('review.json',{peer:arg,trial:pair.trial})
   return say({trial:pair.trial,local:me.address,peer:arg,nodes:pair.pins,
    scope:'Fresh text grants for 10 minutes, one SHA-256 service in each direction, encrypted confirmations. No AI or tools.',
    disclosure:'Relays see trial addresses, synthetic requests and results. Share no real content. The proof includes IDs, timestamps and signatures.',
    next:'Check the full trial code and both node keys independently with your peer. Only run after both parties consent.'})
  }
  if(op==='status'&&!has('review.json'))return say({address:me.address,phase:'awaiting review'})
  const review=read('review.json'),pair=pairing(pins,me.address,review.peer)
  must(review.trial===pair.trial,403)
  if(op==='run'){
   must(hasArgs(3)&&arg===review.trial&&!has('journal.json'),403)
   phase='node discovery'
   say({discovery:await preflight(pair)})
   save('journal.json',approval(pair,me))
  }else must(hasArgs(2))
  if(op==='status'&&!has('journal.json'))return say({address:me.address,trial:pair.trial,phase:'reviewed'})
  const state=read('journal.json')
  const persist=x=>save('journal.json',x,true)
  const actor=participant({me,pair,state,persist})
  if(op==='status'){
   return say({address:me.address,trial:pair.trial,authorizedUntil:state.grant.p.until,
    checkpoint:state.closed?'closed':state.closing?'closing':state.mutual?'mutual':state.proof?'signed':
     state.sent?'confirming':state.outbound?'submitted':state.inbound?'offered':state.enabled?'waiting':'started',
    evidence:state.proof?audit(pair,state.proof):null,closure:state.closed||null})
  }
  if(op==='close'){
   phase='close'
   const closed=await actor.close()
   say(closed)
   if(!closed.ok)process.exitCode=2
   return
  }
  const until=state.grant.p.at+windowSeconds
  const finish=Math.min(until,now()+240)
  let previous
  phase='exchange'
  for(;;){
   if(state.closed&&!state.mutual)throw Object.assign(Error('ended'),{status:410})
   if(!state.mutual&&now()>=until)throw Object.assign(Error('expired'),{status:410})
   const result=await actor.tick()
   if(result.phase==='complete'){
    if(!has('proof.json'))save('proof.json',state.proof)
    must(isDeepStrictEqual(read('proof.json'),state.proof))
    return say({...result,local:home(me.address),artifact:'proof.json',notice:'Share only with consent. One trial, even if both sides export it.'})
   }
   if(previous!==result.phase){
    console.log('Joint trial — '+result.phase)
    previous=result.phase
   }
   if(now()>=finish){
    console.error('Paused while waiting for the peer. Run resume before the original 10 minutes expire, or close now.')
    process.exitCode=2
    return
   }
   await sleep(Math.max(1,Math.min(finish-now(),result.seconds))*1000)
  }
 }finally{store.release()}
}
try{await main()}catch(e){
 const hints={403:'Check consent, peer, scope, original revision and pins.',404:'Original record not found. No substitute will be submitted.',
  408:'Check the local clock.',409:'Check the existing signed grant or closure.',410:'This round stopped or expired.',429:'Wait before retrying.'}
 console.error('Trial not confirmed during '+phase+'.',hints[e.status]||'Check inputs, connectivity, storage and directory lock.')
 if(phase==='exchange'||phase==='close')console.error('Inspect status. Use resume on the same folder to reconcile a lost reply. Use close to end this trial. Never share the folder.')
 else if(phase==='node discovery')console.error('No grant requested. Both operators must already trust the selected service nodes.')
 else console.error(guide)
 process.exitCode=1
}
