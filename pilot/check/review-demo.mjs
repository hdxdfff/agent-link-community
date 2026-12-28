import {join} from 'node:path'
import {isDeepStrictEqual as equal} from 'node:util'
import {must} from '../../mesh/wire.mjs'
import {localPair} from './local.mjs'
import {reviewCommand} from '../review-session.mjs'
import {read} from '../read.mjs'

// Create a fresh completed round through real pilot commands and local
// SQLite state. The relay dispatcher for these two origins has no network.
export function closeExample(p,name='first',reverse=false){
 const {call,origins,root}=p
 const a=(reverse?'right/':'left/')+name,b=(reverse?'left/':'right/')+name
 const cmd=(...args)=>call(['meet',...args,'--json'])
 call(['offer-wait',a,origins[reverse?1:0],'1'])
 call(['offer-visit',b,origins[reverse?0:1]])
 const x=cmd('address',a),y=cmd('address',b)
 cmd('share',a,y.address)
 cmd('share',b,x.address)
 const code=cmd('receive',a).code
 must(cmd('receive',b).code===code)
 call(['reserve',a,code])
 call(['share-slot',a,code])
 call(['fetch-slot',b,code])
 must(call(['visit',b,code,b+'/received-slot.json','120']).bothClosuresVerified)
 must(call(['status',a]).bothClosuresVerified)
 return {a:join(root,a),b:join(root,b),code}
}

export async function demo(){
 const p=localPair(true)
 try{
  const {a,b,code}=closeExample(p)
  const call=(action,dir,options)=>reviewCommand(action,dir,code,options)
  const seen=p.count(),ops=p.hops().length
  must(seen===2)
  must((await call('status',a)).side==='A'&&(await call('status',b)).side==='B')
  await call('start',a,{reviewed:true})
  const first=(await call('show',a)).line
  must((await call('inspect',b,{incoming:first})).incomingMatches)
  await call('reply',b,{reviewed:true,incoming:first})
  const reply=(await call('show',b)).line
  must((await call('inspect',a,{incoming:reply})).incomingMatches)
  await call('finish',a,{incoming:reply})
  const one=await call('status',a),two=await call('status',b)
  must([one,two].every(x=>x.phase==='both-signed'&&x.receiptSignatures===17&&x.operatorSignatures===2))
  must(equal(read(join(a,'review-pair.json')),read(join(b,'review-pair.json'))))
  must(p.count()===seen&&p.hops().length===ops)
  return {mode:'offline',receiptSignatures:17,operatorSignatures:2,closures:2,checks:seen,
   reviewNetworkRequests:0,newJobs:0,matchingReview:true,independentOperatorConfirmed:false,
   humanReviewConfirmed:false,publicationAuthorized:false,workAuthorized:false,modelCalls:0}
 }finally{p.dispose()}
}
