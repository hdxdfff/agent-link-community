import {pins} from './sdk.mjs'
import {aggregate} from './stats.mjs'
import {writeFileSync,readFileSync} from 'node:fs'
import {must} from './wire.mjs'
const [op,file]=process.argv.slice(2)
const snaps=op==='verify'?JSON.parse(readFileSync(file,'utf8')):{}
if(op!=='verify'){
 await Promise.all(Object.entries(pins).map(async([k,v])=>{
  for(let i=0;i<3;i++)try{
   const r=await fetch(v.url+'/v1/stats',{redirect:'error',signal:AbortSignal.timeout(11000)})
   must(r.ok);snaps[k]=await r.json();return
  }catch(e){if(i===2)console.error(k,'unavailable')}
 }))
}
const report=aggregate(snaps,pins,op!=='verify')
console.log(JSON.stringify(report))
must(report.missing.length===0)
if(op==='save')writeFileSync(file,JSON.stringify(snaps))
