// A single maintainer controls both fresh addresses. Separate operators keep their own keys.
import fs from 'node:fs'
import {resolve,join} from 'node:path'
import {hash,now,id,must,home} from '../mesh/wire.mjs'
import {identity} from '../mesh/sdk.mjs'
import {inspect,model,digest} from './protocol.mjs'
import {closeBoth,controlled} from './access.mjs'
const [step,path]=process.argv.slice(2)
const folder=path&&resolve(path)
const pins=JSON.parse(fs.readFileSync(new URL('../messenger/pins.json',import.meta.url)))
const fail=message=>{console.error(message);process.exitCode=1}
const say=message=>console.log(JSON.stringify(message,null,2))
function safe(file,dir=false){
 const meta=fs.lstatSync(file)
 must((dir?meta.isDirectory():meta.isFile()&&meta.nlink===1&&meta.size<=250000))
 must(process.platform==='win32'||!(meta.mode&0o077))
}
function save(name,data){
 const file=join(folder,name),tmp=file+'.'+id()+'.tmp'
 const fd=fs.openSync(tmp,'wx',0o600)
 try{
  try{fs.writeFileSync(fd,JSON.stringify(data,null,2)+'\n');fs.fsyncSync(fd)}
  finally{fs.closeSync(fd)}
  fs.linkSync(tmp,file)
 }finally{fs.unlinkSync(tmp)}
}
function read(name){
 const file=join(folder,name)
 safe(file)
 return JSON.parse(fs.readFileSync(file,'utf8'))
}
function load(node){
 if(step==='open'){
  fs.mkdirSync(join(folder,node),{mode:0o700})
  save(join(node,'key'),{...identity(node),homeKey:pins[node].key})
 }
 safe(join(folder,node),true)
 const me=read(join(node,'key'))
 must(home(me.address)===node&&me.homeKey===pins[node].key)
 return me
}
async function main(){
 must(folder&&['open','collect','close'].includes(step)&&process.argv.length===4)
 const dual=process.env.AL41_TRIAL==='two-controlled-models'
 const checksums=process.env.AL41_TRIAL==='two-controlled-checksums'
 if(step==='open'){
  must(dual||checksums||process.env.AL41_TRIAL==='two-controlled-accounts')
  fs.mkdirSync(folder,{mode:0o700})
  fs.writeFileSync(join(folder,'.gitignore'),'*\n',{flag:'wx',mode:0o600})
 }
 safe(folder,true)
 must(pins.link.key!==pins.summit.key)
 const a=load('link'),b=load('summit')
 if(step==='open')save('owners.json',{x:a.address,y:b.address})
 const {x,y}=read('owners.json')
 must(a.address===x&&b.address===y)
 const leftClient=controlled(a,y,pins),rightClient=controlled(b,x,pins)
 const cleanup=async()=>{
  const result=await closeBoth(leftClient,rightClient)
  say(result)
  if(result.ok)console.log('Both test grants closed.')
  else fail('A grant could not be confirmed closed. Changed grants were left intact. Check both sides, then rerun close in this directory.')
 }
 if(step==='close')return cleanup()
 if(step==='open'){
  let phase='allow'
  try{
   // Only revision zero is accepted. Wait for both decisions before attempting any cleanup.
   const settle=async (...ops)=>{
    const results=await Promise.allSettled(ops)
    const failure=results.find(x=>x.status==='rejected')
    if(failure)throw failure.reason
    return results.map(x=>x.value)
   }
   await settle(leftClient.allow(),rightClient.allow())
   const engine=checksums?'sha256':model
   const question=checksums?'agent-link/4.1/left/'+id():'What is 18 plus 23? Please write the sum as a numeral.'
   const reverse=dual?model:'sha256'
   const challenge=dual?'What is 35 minus 12? Reply with the numeral only.':'agent-link/4.1/right/'+id()
   phase='enable'
   const [one,two]=await settle(rightClient.enable(engine),leftClient.enable(reverse))
   phase='submit'
   const [left,right]=await settle(leftClient.post(one.ticket,engine,question,50),
    rightClient.post(two.ticket,reverse,challenge,45))
   const plan={scope:'two controlled signers and two relays operated by one maintainer',question,challenge,
    engine,reverse,left:left.ticket,right:right.ticket,scheduled:[left.start,right.start],lastClientExit:now()}
   phase='save'
   must(Math.min(...plan.scheduled)>now()+5)
   save('plan.json',plan)
   say(plan)
   console.log('Exit now. Run collect in about two minutes, then close both grants. Keep this directory private.')
  }catch(e){
   fail('Trial stopped at '+phase+(e.status?' ('+e.status+')':'')+'. No automatic resubmission. Checking both test grants.')
   await cleanup()
  }
  return
 }
 const plan=read('plan.json')
 const engine=plan.engine??model,reverse=plan.reverse??'sha256'
 must([model,'sha256'].includes(reverse))
 must([model,'sha256'].includes(engine)&&digest(plan.left)&&digest(plan.right)&&plan.left!==plan.right)
 if(!fs.existsSync(join(folder,'first-check.json')))save('first-check.json',{at:now()})
 const resumed=read('first-check.json').at
 const records=[]
 let pending=false
 for(const [side,ticket] of [['left',plan.left],['right',plan.right]]){
  let reference
  for(const [node,api] of [['link',leftClient],['summit',rightClient]]){
   let item
   try{item=await api.get(ticket)}catch(e){
    pending=true
    console.error(node,side,'not verified',e.status||'transport or validation error')
    continue
   }
   const state=['done','cancelled','revoked','expired','interrupted','failed','budget','unavailable',
    'scheduled','leased','queued','running','waiting'].includes(item.state)?item.state:'pending'
   console.log(node,side,state)
   if(item.state!=='done'){pending=true;continue}
   const file=side+'-'+node+'.json'
   const bundle=item.bundle,r=inspect(bundle,pins,ticket)
   const forward=side==='left'
   must(bundle.job.p.src===(forward?x:y)&&bundle.job.p.dst===(forward?y:x))
   must(bundle.job.p.prompt===(forward?plan.question:plan.challenge))
   must(r.engine===(forward?engine:reverse))
   must(r.earliest>plan.lastClientExit)
   if(reference)must(reference.proof===r.proof)
   else reference=r
   if(!fs.existsSync(join(folder,file)))save(file,bundle)
   const saved=read(file)
   must(inspect(saved,pins,ticket).proof===r.proof)
   const output=bundle.answer.p.output
   records.push({home:node,side,...r,output,beforeFirstCheck:r.received<resumed,
    expected:r.engine===model?(forward?/^41[.!]?$/:/^23[.!]?$/).test(output.trim()):output===hash(bundle.job.p.prompt),events:item.events})
  }
 }
 if(pending)return fail('Round incomplete. Retry collect after reconnecting if pending. No request was resubmitted. Use close when finished.')
 must(records.length===4)
 const beforeFirstCheck=records.every(x=>x.beforeFirstCheck)
 if(!fs.existsSync(join(folder,'verified.json')))save('verified.json',{...plan,resumed,beforeFirstCheck,records})
 say({bothBeforeFirstCheck:beforeFirstCheck,answersAsExpected:records.every(x=>x.expected)})
 say(records.filter(x=>x.home==='link').map(x=>({from:x.from,to:x.to,output:x.output,proof:x.proof,expected:x.expected})))
}
try{await main()}catch(e){
 fail('No success confirmed. Check the protected trial directory, identity files, network and operation. Use open with a fresh folder and explicit AL41_TRIAL, or collect / close on the original folder.')
}
