// Internal helper. Recheck this operator's trial and the agent's exact signed
// historical comparison before the operator key is read. No transport.
import {lstatSync} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {check,exact,hash,must,now,raw,stamp} from '../../mesh/wire.mjs'
import {read} from '../read.mjs'
import {reviewCommand} from '../review-session.mjs'
import {reviewedRound} from '../operator-review.mjs'

const hashOf=(...parts)=>hash(JSON.stringify(['AgentLink/ContactHistory/1',...parts]))
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const agent='contact.history.agent',operator='contact.history.operator'
const af='at side binding prior operator peer'
const of='at side binding prior agent signature peer'
function privateFile(path,dir=false){
 const s=lstatSync(path)
 must(dir?s.isDirectory():s.isFile()&&s.nlink===1)
 must(process.platform==='win32'||s.uid===process.getuid()&&(s.mode&0o077)===0)
}
function before(line,binding,keys,agents,t){
 must(typeof line==='string'&&line.length===191)
 const m=/^ALH1\.A\.([1-9][0-9]{9})\.([A-Za-z0-9_-]{86})\.([A-Za-z0-9_-]{86})$/.exec(line)
 must(m)
 const at=Number(m[1])
 must(at<=t&&t<at+86400)
 const base={side:'A',binding,prior:'none',at}
 check({p:{...base,kind:agent,key:agents[0],operator:keys[0],peer:agents[1]},sig:m[2]},agents[0],agent,af)
 check({p:{...base,kind:operator,key:keys[0],agent:agents[0],signature:m[2],peer:keys[1]},sig:m[3]},keys[0],operator,of)
 return hash(line)
}
async function main(){
 must(process.argv.length===2)
 const blocks=[]
 let size=0
 for await(const block of process.stdin){
  size+=block.length
  must(size<=8192)
  blocks.push(block)
 }
 const text=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(blocks))
 const q=JSON.parse(text)
 must(JSON.stringify(q)===text)
 exact(q,'root code history packet first decision')
 const {root,code,history,packet,first}=q
 must(q.decision==='compare-history-once'&&resolve(root)===root&&digest(code)&&digest(history))
 privateFile(root,true)
 privateFile(dirname(root),true)
 const old=await reviewCommand('status',root,code)
 must(old.phase==='both-signed'&&old.receiptSignatures===17&&old.operatorSignatures===2)
 const pair=read(join(root,'review-pair.json'),true)
 const r=reviewedRound(read(join(root,'receipt.json'),true),code)
 const trial=hashOf('appointment',code,pair.first,pair.reply)
 const binding=hashOf('private-only',trial,history)
 const {side,at,key,peer}=packet.p
 raw(key);raw(peer)
 must(side===old.side&&Number.isSafeInteger(at)&&Math.abs(now()-at)<=30)
 const nodes=[r.deal.nodes[r.first],r.deal.nodes[1-r.first]]
 const keys=nodes.map(n=>n.owner)
 const i=side==='A'?0:1
 const reserved=nodes.flatMap(n=>[n.owner,n.key,...n.agent.split(':').slice(2)])
 must(new Set([...reserved,key,peer]).size===10)
 const prior=i===0?'none':before(first,binding,keys,[peer,key],at)
 must(i===1||first===null)
 const p=check(packet,key,agent,af)
 must(p.binding===binding&&p.prior===prior&&p.operator===keys[i])
 for(const name of ['contact-history-stop.json','contact-history-pair.json','contact-history-first.json'])
  must(!lstatSync(join(root,name),{throwIfNoEntry:false}))
 const file=join(dirname(root),'operator.key')
 privateFile(file)
 const owner=read(file,true)
 exact(owner,'key secret')
 must(owner.key===keys[i])
 const signed=stamp(owner,operator,{at,side,binding,prior,agent:key,signature:packet.sig,peer:keys[1-i]})
 check(signed,keys[i],operator,of)
 process.stdout.write(signed.sig)
}
try{await main()}catch{process.exitCode=1}
