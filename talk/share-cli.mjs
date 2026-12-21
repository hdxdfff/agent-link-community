import {writeFileSync} from 'node:fs'
import {must} from '../mesh/wire.mjs'
import {read} from './contact-cli.mjs'
import {reviewShare,sealShare,matchShare,maxShareBytes} from './share.mjs'

export async function runShare(op,args,pins,me){
 try{
  const [introduction,conversation,withdrawal]=[7600,76000,3000].map((max,i)=>read(args[i],max))
  const files={introduction,conversation,withdrawal}
  const common={offline:true,historical:true,grantsCreated:false,currentGrantsChecked:false,
   modelVerified:false,independentOperatorsVerified:false}
  const print=v=>console.log(JSON.stringify({...common,...v},null,2))
  if(op==='review-share'){
   must(args.length===3)
   return print({discloses:['signed introduction','conversation proofs','withdrawal','both public addresses',
    'timings and message references'],...await reviewShare(files,{pins})})
  }
  must(args[3]==='--peer'&&typeof args[4]==='string')
  const options={pins,expectedPeerFingerprint:args[4]}
  if(op==='seal-share'){
   must(args.length===9&&args[5]==='--approve'&&args[7]==='--out')
   const data=await sealShare(me,files,{...options,approve:args[6]})
   writeFileSync(args[8],data,{flag:'wx',mode:0o600,flush:true})
   return print({sealed:true,sent:false,bytes:data.length})
  }
  must(op==='match-share'&&args.length===7&&args[5]==='--in')
  const incoming=read(args[6],maxShareBytes)
  print({matched:true,...await matchShare(me,files,incoming,options)})
 }catch(e){
  console.error(e.code==='EEXIST'?'Choose a new output file.':
   'Check the original three local files, contact, approval and sealed file. Nothing was sent.')
  process.exitCode=1
 }
}
