// Read only the public record(s), never a key or a live relay. No fallback
// from a rejected second record to a one-sided result.
import {fileURLToPath} from 'node:url'
import {existsSync,realpathSync} from 'node:fs'
import {check,exact,must} from '../../mesh/wire.mjs'
import {read} from '../read.mjs'
import {agreement,scheduled,localVisit,localScope,verifyBundle,verifyClosed} from '../protocol.mjs'

export function classify(expected,record,other=undefined){
 const paired=Object.hasOwn(record,'closures')
 exact(record,paired?'bundle closures':'bundle closed')
 const {bundle}=record
 must(scheduled(bundle.version))
 const v=verifyBundle(bundle,expected),deal=agreement(bundle.offers)
 const h=deal.host,g=1-h
 let ends=[null,null]
 if(paired){
  must(other===undefined&&Array.isArray(record.closures)&&record.closures.length===2)
  ends=record.closures
  // receipt.json is the established dual-completion format.
  verifyClosed(bundle,expected,ends)
 }else{
  const i=record.closed.p.side
  must(i===0||i===1)
  ends[i]=record.closed
  if(other!==undefined){
   exact(other,'closed')
   ends[1-i]=other.closed
   must(ends[1-i]!==null)
  }
 }
 function terminal(i){
  const r=ends[i]
  if(r===null)return 'unknown'
  const p=check(r,deal.nodes[i].key,'trial.closed','at code side until state summary')
  must(p.code===expected&&p.side===i&&p.until===v.until&&Number.isSafeInteger(p.at))
  const mine=bundle.legs[i],theirs=bundle.legs[1-i]
  must(p.at>=Math.max(v.from,mine.ack.p.at,theirs.answer.p.at)&&p.at<v.until)
  if(p.state==='closed'){
   // Only the host stop in the asymmetric history profile is in scope.
   must(!paired&&other!==undefined&&i===h&&record.closed.p.side===g&&p.summary==='')
   return 'closed'
  }
  must(p.state==='complete'&&p.summary===v.summary&&p.at>=theirs.ack.p.at-10)
  return 'complete'
 }
 const host=terminal(h),visitor=terminal(g)
 const complete=host==='complete'&&visitor==='complete'
 if(complete&&!paired)verifyClosed(bundle,expected,ends)
 const status=complete?'complete':host==='closed'?'cancelled':host==='unknown'?'visitor-only':'host-only'
 return {...(deal.protocol===localVisit?localScope:{}),status,host,visitor,code:expected,transcript:v.summary,
  signatures:v.signatures+ends.filter(Boolean).length,checks:2,acknowledgements:2,
  completionClosures:[host,visitor].filter(x=>x==='complete').length,jointCompletion:complete,
  independentOperatorConfirmed:false,workAuthorized:false,action:'none'}
}

if(typeof AGENT_LINK_MCP_BUILD==='undefined'&&process.argv[1]&&existsSync(process.argv[1])&&realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url))){
 try{
  const [code,path,...extra]=process.argv.slice(2)
  must(code&&path&&extra.length<=1)
  const verdict=classify(code,read(path),extra.length?read(extra[0]):undefined)
  console.log(JSON.stringify(verdict))
  process.exitCode=verdict.jointCompletion?0:2
 }catch{
  console.error('No verdict. Check the separately agreed code and unedited record files.')
  process.exitCode=1
 }
}
