import {inspect,direction} from './sdk.mjs'
import {must,now,check} from './wire.mjs'
import {readFileSync} from 'node:fs'
const folder=process.argv[2]
for(const side of ['east','west']){
 const {a,b,link}=direction(side)
 const get=async what=>folder?JSON.parse(readFileSync(folder+'/'+side+'-'+what+'.json')):fetch(a.url+'/v1/'+what,{redirect:'error',signal:AbortSignal.timeout(20000)}).then(r=>{must(r.ok);return r.json()})
 const card=check(await get('card'),a.relay,'card','node at peer link active until')
 must(card.node===a.node&&card.link===link&&card.peer===b.relay&&card.active===1&&(folder||Math.abs(card.at-now())<=120))
 const snapshot=await get('stats')
 const r=inspect(snapshot,side,!folder)
 console.log(side,JSON.stringify(r.stats),'job error',r.lastError,'latest',r.proof?.q.p.id,r.proof?.r.p.output)
 must(r.proof&&r.lastError===0)
 must(r.proof.q.p.service==='incident'&&r.proof.done.p.at<=snapshot.p.at+60)
 if(snapshot.p.at<card.until-23*86400)must(snapshot.p.at-r.proof.done.p.at<13*3600)
}
