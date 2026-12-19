import {readFileSync,writeFileSync,appendFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {aggregate} from '../mesh/stats.mjs'
import {must} from '../mesh/wire.mjs'
const read=f=>JSON.parse(readFileSync(f))
export const sets=[read(new URL('../mesh/peers.json',import.meta.url)),read(new URL('./trial-pins.json',import.meta.url))]
export function measure(data,live=true,groups=sets){
 const rows=groups.map(g=>aggregate(data,g,live))
 const summary=[]
 for(const report of rows){
  must(!report.missing.length,503)
  for(const {name} of report.nodes){
   const r=JSON.parse(data[name].p.body)
   for(const f of ['lab','senders','unreviewed','results','total'])must(Number.isSafeInteger(r[f])&&r[f]>=0&&r[f]<=r.total)
   must(r.unreviewed<=r.senders&&r.unreviewed<=r.total-r.lab)
   const edges=report.edges.filter(e=>e.from===name)
   const read=edges.reduce((a,e)=>a+e.read,0)
   must(r.results<=read)
   summary.push({name,sent:r.total,read,results:r.results,knownTestMessages:r.lab,unclassifiedSendingKeys:r.unreviewed})
  }
 }
 return {windowHours:24,relays:summary,independentlyVerifiedOperators:null,note:'Temporary tests and other unclassified keys are not evidence of new users. Review operator control and consent separately.'}
}
async function poll(){
 const entries=Object.entries(Object.assign({},...sets))
 const data={}
 await Promise.all(entries.map(async([n,t])=>{
  for(let i=0;i<3;i++)try{
   const r=await fetch(t.url+'/v1/stats',{redirect:'error',signal:AbortSignal.timeout(13000)})
   must(r.ok);data[n]=await r.json();return
  }catch{if(i===2)console.error('No snapshot:',n)}
 }))
 return data
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [op,file]=process.argv.slice(2)
 const data=op==='verify'?read(file):await poll()
 const report=measure(data,op!=='verify')
 if(op==='save')writeFileSync(file,JSON.stringify(data))
 console.log(JSON.stringify(report))
 if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,[
  '### Signed 24-hour relay activity','','Relay | Sent | Read | Linked results read | Known test messages | Unclassified sending keys',
  '---|---:|---:|---:|---:|---:',...report.relays.map(x=>Object.values(x).join(' | ')),'',report.note,'Overlapping windows must not be summed.',''].join('\n'))
}
