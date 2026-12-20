// Offline, independent reader for a fixed four-request MARC return pass.
import {readFileSync, readdirSync, lstatSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {must, check, hash, raw} from '../mesh/wire.mjs'
import {expected, ids, name, fixture, inspect, witness} from './protocol.mjs'

function canonical(x){
 if(Array.isArray(x))return '['+x.map(canonical).join(',')+']'
 if(x&&typeof x==='object')return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}'
 return JSON.stringify(x)
}
function load(folder,file){
 const path=join(folder,file), stat=lstatSync(path)
 must(stat.isFile()&&stat.size>0&&stat.size<12000)
 const content=readFileSync(path), value=JSON.parse(content)
 must(content.equals(Buffer.from(canonical(value))))
 return value
}
export function history(folder,{sender,receiver,origin,start,until}){
 raw(sender);raw(receiver)
 must(sender!==receiver&&Number.isSafeInteger(start)&&Number.isSafeInteger(until)&&start>0&&until>start&&until-start<=3600)
 must(typeof origin==='string'&&origin.length<=261&&/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(origin))
 const terms={kind:'replay.window',test:name,fixture,key:receiver,sender,origin,method:'POST',path:'/v1/deliver',start,until,count:4,retries:0}
 const run=hash('AgentLink/MARC/window/1\n'+canonical(terms))
 const id=run.slice(0,32)
 const files=readdirSync(folder).sort(), n=files.length-1
 must(n>=1&&n<=4&&files.join(' ')===Array.from({length:n},(_,i)=>'step-'+(i+1)+'.json').concat('window.json').join(' '))
 const grant=check(load(folder,'window.json'),receiver,'replay.window','test fixture sender origin method path start until count retries run')
 must(canonical(grant)===canonical({...terms,run:id}))
 const records=[]
 for(let i=0;i<n;i++){
  const receipt=load(folder,'step-'+(i+1)+'.json')
  const p=check(receipt,receiver,'replay','run step at sender fixture test records summary')
  must(p.run===id&&p.fixture===fixture&&p.test===name&&p.sender===sender&&p.step===i+1)
  must(Number.isSafeInteger(p.at)&&p.at>=start&&p.at<until&&(i===0||records[i-1].at<=p.at))
  const event=JSON.parse(p.records)[i]
  witness(id,i+1,sender,event.signature)
  records.push({step:i+1,id:ids[i],at:p.at,digest:expected[i],result:i===3?'duplicate':'inserted',signature:event.signature})
  must(p.records===canonical(records))
  must(p.summary===canonical({deliveries:i+1,logical:Math.min(i+1,3),retrieve:+(i>0),answerUnchanged:i>1,taskDisclosure:null}))
  if(i===3)inspect(receipt,receiver,id,sender)
 }
 return {complete:n===4,receiverSignatures:n,senderSignatures:n,windowSignatures:1,
  logical:new Set(records.map(x=>x.id)).size,sequence:[0,1,2,1].slice(0,n),online:false}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [folder,sender,receiver,origin,start,until]=process.argv.slice(2)
  must(process.argv.length===8&&[start,until].every(t=>/^[1-9][0-9]{0,15}$/.test(t)))
  console.log(JSON.stringify(history(folder,{sender,receiver,origin,start:Number(start),until:Number(until)})))
 }catch{
  console.error('Evidence rejected. Supply FOLDER SENDER RECEIVER ORIGIN START UNTIL from the agreed trial.')
  process.exitCode=1
 }
}
