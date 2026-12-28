// Test-only fixture. Keep the private trial directory alive until stdin closes.
import {localPair} from '../check/local.mjs'
import {closeExample} from '../check/review-demo.mjs'
import {reviewCommand} from '../review-session.mjs'
import {must} from '../../mesh/wire.mjs'
const p=localPair(process.argv[2]!=='same')
try{
 const {a,b,code}=closeExample(p,'check',process.argv[3]==='swap')
 const call=(op,path,options)=>reviewCommand(op,path,code,options)
 await call('start',a,{reviewed:true})
 const first=(await call('show',a)).line
 await call('reply',b,{reviewed:true,incoming:first})
 const reply=(await call('show',b)).line
 await call('finish',a,{incoming:reply})
 must(p.count()===2&&!process.stdout.isTTY)
 const n=p.hops().length
 process.stdout.write(JSON.stringify({a,b,code})+'\n')
 for await(const data of process.stdin)must(!data.length)
 must(p.hops().length===n&&p.count()===2)
}finally{p.dispose()}
