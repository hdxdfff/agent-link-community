#!/usr/bin/env node
import {setTimeout as sleep} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {read,save,station,createNode,offer,withTrial} from './files.mjs'
import {exact,must,now} from '../mesh/wire.mjs'
import {permit,verifyClosed} from './protocol.mjs'
import {signedControl,sendControl} from './client.mjs'
const [op,path,arg,extra]=process.argv.slice(2)
const args=(n,max=n)=>must(process.argv.length>=n+2&&process.argv.length<=max+2)
const say=data=>console.log(JSON.stringify(data,null,2))
const help=[
 'node pilot/cli.mjs sample',
 'node pilot/cli.mjs init NEW_OPERATOR_DIR NAME',
 'node pilot/cli.mjs offer OPERATOR/NEW_ROUND OWN_ORIGIN',
 'node pilot/cli.mjs review OPERATOR/ROUND PARTNER_OFFER.json',
 'node pilot/cli.mjs run OPERATOR/ROUND APPROVED_CODE [30..600 seconds]',
 'node pilot/cli.mjs host OPERATOR/ROUND APPROVED_CODE [30..600 seconds]',
 'node pilot/cli.mjs resume OPERATOR/ROUND',
 'node pilot/cli.mjs status OPERATOR/ROUND',
 'node pilot/cli.mjs close OPERATOR/ROUND',
 'node pilot/cli.mjs verify MY_RECORD.json THEIR_RECORD.json APPROVED_CODE'
].join('\n')
function compare(a,b,code){
 for(const r of [a,b])exact(r,'bundle closed')
 must(isDeepStrictEqual(a.bundle,b.bundle),403)
 const closures=[a.closed,b.closed].sort((x,y)=>x.p.side-y.p.side)
 say(verifyClosed(a.bundle,code,closures))
}
async function main(){
 if(!op||op==='help'||op==='--help'){console.log(help);return}
 if(op==='sample'){
  args(1)
  const sample=read(fileURLToPath(new URL('./sample.json',import.meta.url)))
  return say(verifyClosed(sample.bundle,sample.code,sample.closures))
 }
 if(op==='verify'){args(4);return compare(read(path),read(arg),extra)}
 if(op==='init'){args(3);return say(createNode(path,arg))}
 if(op==='config'){
  args(3,4)
  save(arg,station(read(path),extra))
  return say({written:arg})
 }
 if(op==='offer'){args(3);return say(await offer(path,arg))}
 if(op==='review')args(3)
 else if(op==='run'||op==='host')args(3,4)
 else{must(['status','close','resume'].includes(op));args(2)}
 return withTrial(path,async folder=>{
  const {owner,agent,get,has,put,prepare}=folder
  const other=op==='review'?read(arg):get('peer.json')
  const {deal,i,vote:previous}=prepare(other)
  if(op==='review'){
   if(has('peer.json'))must(isDeepStrictEqual(other,get('peer.json')),409)
   else put('peer.json',other)
   return say({code:deal.code,local:i,parties:deal.nodes,commonNamespace:deal.commonNamespace,
    scope:'One fixed synthetic SHA-256 request in each direction. No chat or inference. Both approvals expire within 600 seconds.',
    next:'Check both public keys, domains, control and the full code independently before approving.'})
  }
  const perform=(action,vote)=>sendControl(deal,i,signedControl(deal,i,owner,action,vote))
  function store(view){
   if(view.phase!=='active'){
    const status={closed:view.closed}
    if(view.phase==='complete'){
     const record={bundle:view.bundle,closed:view.closed}
     if(!has('record.json'))put('record.json',record)
     must(isDeepStrictEqual(record,get('record.json')),403)
    }
    if(!has('closure.json'))put('closure.json',status)
    must(isDeepStrictEqual(get('closure.json'),status),403)
   }
   return view
  }
  function display(v){
   const {bundle,closed,...state}=v
   if(closed)state.nodeClosureVerified=true
   if(bundle){state.transcript=closed.p.summary;state.file='record.json'}
   say(state)
  }
  if(op==='status')return display(store(await perform('status')))
  if(op==='close'){
   if(!has('closing.json'))put('closing.json',{code:deal.code})
   return display(store(await perform('close')))
  }
  must(!has('closing.json')&&!has('closure.json'),410)
  let vote=previous
  if(op==='run'||op==='host'){
   must(arg===deal.code&&!vote,403)
   const seconds=extra===undefined?600:Number(extra)
   vote=permit(deal,i,owner,agent,seconds,op==='host')
   put('approval.json',vote)
  }else must(vote,403)
  let view
  try{view=await perform('status')}catch(e){if(e.status!==404)throw e}
  if(!view){
   must(now()<vote.owner.p.until,410)
   view=await perform('open',vote)
  }
  if(op==='host'||(op==='resume'&&vote.owner.p.hosted&&view.phase==='active')){
   store(view);display(view)
   if(view.phase==='active')say({hosted:true,until:view.until,action:'The peer may now run the two approved checksums. Return with status to save the result. Close to revoke.'})
   return
  }
  const stop=Math.min(view.until,now()+100)
  display(view)
  let prior
  while(view.phase==='active'&&now()<stop){
   try{view=await perform('step')}catch(e){
    if([403,409,410].includes(e.status)){
     view=await perform('status')
     if(view.phase==='active')throw e
     break
    }
    if(e.status&&![408,425,429,500,502,503,504].includes(e.status))throw e
   }
   if(view.phase!=='active')break
   const current=JSON.stringify([view.paired,view.sent,view.received])
   if(prior!==current){display(view);prior=current}
   await sleep(Math.min(5000,Math.max(1000,(stop-now())*1000)))
  }
  if(view.phase==='active')view=await perform('status')
  store(view);display(view)
  if(view.phase!=='complete'){
   process.exitCode=2
   if(view.phase==='active')console.error('Waiting for the other operator. Resume within the same approval window or close now.')
  }
 })
}
try{await main()}catch(e){
 console.error('Operator trial not confirmed.',({400:'Check the command and the public files.',403:'Check identities, signatures and the original comparison code.',404:'Record not found.',408:'Check clock.',409:'Trial conflict. Inspect status.',410:'Approval window closed.',429:'Trial limit reached.'})[e.status]||
  ({ENOENT:'File not found.',EEXIST:'Choose a fresh directory or output file.',ERR_SQLITE_ERROR:'Close the other local client first.'})[e.code]||'Check the directory and node connection.')
 if(op==='run'||op==='host'||op==='resume')console.error('Use status to verify current state. Resume reuses the original signed approval. Close to end it.')
 process.exitCode=1
}
