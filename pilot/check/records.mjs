// Only the five public records cross this boundary. There is no run log,
// endpoint, operator directory, role assertion or verdict in the input.
import {lstatSync,mkdirSync,opendirSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {check,exact,hash,must} from '../../mesh/wire.mjs'
import {agreement,appointment,digest} from '../protocol.mjs'
import {label as namespace} from './destinations.mjs'
import {classify} from '../reconcile/read.mjs'
import {read} from '../read.mjs'

export const names=['receipt-1.json','receipt-2.json','visitor.json','stop.json','withdrawn.json']

function fingerprint(records){
 return hash(JSON.stringify(['AgentLink/LocalOperatorCheck/1',...names.map(k=>[k,records[k]])]))
}

function checkRoles(offers){
 const deal=agreement(offers)
 must(deal.protocol===appointment&&deal.host===0&&!deal.commonNamespace)
 const {nodes}=deal
 for(const [i,label] of ['left','right'].entries()){
  const n=nodes[i]
  must(n.name===label&&n.wait===(i===0?7200:0))
  const prefix='https://al-pilot-'+label+'-',suffix='.'+namespace(i,true)+'.workers.dev'
  must(n.url.startsWith(prefix)&&n.url.endsWith(suffix))
  must(/^[0-9a-f]{12}$/.test(n.url.slice(prefix.length,-suffix.length)))
 }
 return deal
}

// A pre-visit stop has two signed terminal statements but no transcript.
// This can never serve as evidence of how many requests crossed the wire.
function verifyWithdrawal(record,deal){
 exact(record,'offers closures')
 must(Array.isArray(record.closures)&&record.closures.length===2)
 for(const [side,n] of deal.nodes.entries()){
  const p=check(record.closures[side],n.key,'trial.closed','at code side until state summary')
  must(p.code===deal.code&&p.side===side&&p.state==='closed'&&p.summary==='')
  must(Number.isSafeInteger(p.at)&&Number.isSafeInteger(p.until))
  must(p.at>=deal.earliest&&p.at<p.until&&p.until<=deal.latest)
  must(p.until-p.at===(side===0?7200:45))
 }
 must(record.closures[0].p.at<record.closures[1].p.at)
 return {code:deal.code,status:'closed',host:'closed',visitor:'closed',
  signatures:6,completionClosures:0,jointCompletion:false}
}

export function summarize(records){
 exact(records,names.join(' '))
 const docs=names.map(k=>records[k])
 const deals=[...docs.slice(0,3).map(d=>checkRoles(d.bundle.offers)),checkRoles(docs[4].offers)]
 must(new Set(deals.map(d=>d.code)).size===4)
 must(new Set(deals.flatMap(d=>d.nodes.map(n=>n.agent))).size===8)
 for(const [i,d] of deals.entries()){
  for(const [side,n] of d.nodes.entries()){
   const first=deals[0].nodes[side]
   must(n.url===first.url&&n.key===first.key&&n.owner===first.owner)
  }
  if(i)must(d.earliest>deals[i-1].earliest)
 }
 const results=deals.slice(0,3).map((deal,i)=>{
  const result=classify(deal.code,docs[i],i===2?docs[3]:undefined)
  must(result.signatures===17&&result.status===(i===2?'cancelled':'complete'))
  must(result.jointCompletion===(i!==2))
  const {code,status,host,visitor,signatures,completionClosures,jointCompletion,transcript}=result
  return {code,status,host,visitor,signatures,completionClosures,jointCompletion,transcript}
 })
 results.push(verifyWithdrawal(docs[4],deals[3]))
 return {fingerprint:fingerprint(records),signedRecords:results,independentOperatorConfirmed:false,
  workAuthorized:false,action:'none'}
}

export function verifyFolder(folder,expected){
 const base=resolve(folder)
 must(base&&digest(expected)&&lstatSync(base).isDirectory())
 const dir=opendirSync(base),found=[]
 try{
  for(let f;(f=dir.readSync());){
   must(found.length<names.length&&f.isFile())
   found.push(f.name)
  }
 }finally{dir.closeSync()}
 must(found.length===names.length&&names.every(k=>found.includes(k)))
 const records={}
 for(const name of names){
  const path=join(base,name),s=lstatSync(path)
  must(s.isFile()&&s.nlink===1)
  records[name]=read(path,false,true)
 }
 must(fingerprint(records)===expected)
 return summarize(records)
}

export function saveFolder(folder,records){
 const {fingerprint:expected}=summarize(records)
 mkdirSync(folder,{mode:0o700})
 for(const name of names){
  const data=JSON.stringify(records[name],null,2)+'\n'
  must(Buffer.byteLength(data)<=32768)
  writeFileSync(join(folder,name),data,{flag:'wx',mode:0o600,flush:true})
 }
 return verifyFolder(folder,expected)
}
