// Offline only. Every CLI call creates a fresh process with the network
// replaced by an in-process two-origin dispatcher and private test databases.
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {must} from '../../mesh/wire.mjs'
import {localPair} from './local.mjs'

export function demo(){
 const p=localPair(true),{call,origins,root}=p
 try{
  const a='left/first',b='right/first'
  const cmd=(...args)=>call(['meet',...args,'--json'])
  const hidden=(input,...args)=>call(['meet',...args,'--json'],0,input+'\n')
  call(['offer-wait',a,origins[0],'1'])
  call(['offer-visit',b,origins[1]])
  const left=cmd('address',a),right=cmd('address',b)
  must(hidden(right.address,'share',a,'--private').remaining===4&&hidden(left.address,'share',b,'--private').remaining===4)
  const stop=join(root,'drop-meet.in')
  writeFileSync(stop,'receive',{flag:'wx',mode:0o600})
  try{call(['meet','receive',a,'--json'],75)}finally{unlinkSync(stop)}
  must(cmd('state',b).remaining===3)
  const x=cmd('receive',a),y=cmd('receive',b)
  const code=x.code
  must(code===y.code&&x.source==='encrypted'&&y.source==='encrypted')
  must(cmd('state',b).remaining===2&&p.hops().length===0)
  must(cmd('receive',a).source==='local'&&cmd('state',b).remaining===2)
  must(hidden(code,'reserve',a,'--agreed').workAuthorized===false)
  must(hidden(code,'share-slot',a,'--agreed').pickupsRemaining===4)
  must(hidden(code,'fetch-slot',b).workAuthorized===false)
  must(hidden(code,'inspect',b).granted===false&&p.count()===0)
  must(hidden(code,'visit',b,'--agreed').bothClosuresVerified)
  must(cmd('status',a).bothClosuresVerified)
  const file=a+'/receipt.json'
  must(readFileSync(join(root,file)).equals(readFileSync(join(root,b,'receipt.json'))))
  const result=hidden(code,'verify',a)
  must(result.signatures===17&&result.closures===2&&p.count()===2)
  return {mode:'offline',simulatedRelays:2,publicConnections:0,manualFiles:0,addresses:2,
   lostResponses:1,remainingAfterRestart:2,matchingCodes:true,beforeApprovals:0,
   simulatedChecks:2,signatures:17,closures:2,identicalReceipts:true,
   independentOperatorConfirmed:false,modelCalls:0,workAuthorized:false}
 }finally{p.dispose()}
}
