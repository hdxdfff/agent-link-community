import {writeFileSync} from 'node:fs'
import {must} from '../mesh/wire.mjs'
import {read} from './contact-cli.mjs'
import {reviewRelay,prepareRelay,exchangeRelay,stopRelay,checkRelay,pairRelay} from './parcel.mjs'
import {transferLimit} from '../messenger/parcel-wire.mjs'

export async function runRelay(op,args,pins,me){
 const live=['stop-relay','relay-share'].includes(op)
 try{
  const print=v=>console.log(JSON.stringify({offline:!live,...v},null,2))
  if(op==='pair-relay'){
   must(args.length===6&&args[2]==='--code'&&args[4]==='--history')
   return print(pairRelay(read(args[0],16000),read(args[1],16000),
    {pins,expectedCode:args[3],historyCode:args[5]}))
  }
  if(op==='check-relay'){
   must(args.length===3&&args[1]==='--code')
   return print(checkRelay(read(args[0],16000),{pins,expectedCode:args[2]}))
  }
  if(op==='stop-relay'){
   must(args.length===3&&args[0]==='--plan'&&args[2]==='--live')
   return print(await stopRelay(me,read(args[1],transferLimit),{pins,live:true}))
  }
  const [introduction,conversation,withdrawal]=[7600,76000,3000].map((max,i)=>read(args[i],max))
  const files={introduction,conversation,withdrawal}
  if(op==='review-relay'){
   must(args.length===3)
   const scope=await reviewRelay(files,{pins})
   return print({...scope,relay:pins.link.url,grantsCreated:false,
    relaySees:['contact addresses','roles','withdrawal record','timing','digests and confirmations'],
    peerReceives:['signed introduction','conversation proofs','withdrawal']})
  }
  must(args[3]==='--peer')
  const options={pins,expectedPeerFingerprint:args[4]}
  if(op==='prepare-relay'){
   must(args.length===9&&args[5]==='--approve'&&args[7]==='--out')
   const data=await prepareRelay(me,files,{...options,approve:args[6]})
   writeFileSync(args[8],data,{flag:'wx',mode:0o600,flush:true})
   return print({prepared:true,sent:false,until:JSON.parse(data).offer.p.until})
  }
  must(op==='relay-share'&&args.length===10&&args[5]==='--plan'&&args[7]==='--evidence'&&args[9]==='--live')
  const plan=read(args[6],transferLimit)
  print(await exchangeRelay(me,files,plan,{...options,directory:args[8],live:true}))
 }catch(e){
  const messages={410:'Stopped or expired. No new approval was issued.',
   429:'Relay limit reached. Do not retry automatically.',
   409:'Conflicting state. Check the original plan and evidence.',
   403:'Relay refused this identity or grant revision.'}
  console.error(e.code==='EEXIST'?'Choose a new local plan file.':
   !live?'Check the three originals, fingerprint, plan or trusted code. Nothing was sent.':
   messages[e.status]||'Unconfirmed. Keep the original plan and evidence. Check current state with the same files.')
  process.exitCode=1
 }
}
