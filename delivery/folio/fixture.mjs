import {id,stamp,ref,now} from '../../mesh/wire.mjs'
import {world} from '../../joint/fixture.mjs'
import {meet} from '../../messenger/meet.mjs'

// Run the two relays entirely inside the test process. Only signed records
// and public test pins are retained in sample.json.
export async function exercise(t){
 const {mailbox,addresses,nodes,pins,agents,advance}=world(t,{cardHomes:true})
 const names=['link','summit']
 const act=(i,k,extra)=>stamp(agents[i].signing,k,{src:addresses[i],at:now(),id:id(),...extra})
 function contact(home){
  const other=1-home,node=nodes[names[home]]
  const call=(i,k,args)=>{
   const query=act(i,'meet.'+k,args)
   const receipt=meet(node,query,'192.0.2.1')
   advance(2)
   return {format:'agentlink.meet.1',query,receipt}
  }
  const room=ref(call(home,'offer',{until:now()+600}).query)
  const join=ref(call(other,'join',{room}).query)
  call(home,'confirm',{room,join})
  const b=call(other,'confirm',{room,join})
  const a=call(home,'view',{room})
  return [a,b]
 }
 const pair=contact(0),grants=[]
 // A Link user previously closed a grant, Summit is still on its first.
 await mailbox[0].allow(addresses[1],['text'],1)
 await mailbox[0].cut(addresses[1])
 for(const i of [0,1])grants.push(await mailbox[i].allow(addresses[1-i],['text'],1))
 async function transfer(i){
  const j=1-i,author=mailbox[i],address=addresses[j]
  const packet=author.prepare(address,'text',i?'lab response':'lab request')
  await author.submit(packet)
  advance(7)
  const node=nodes[names[j]],target=packet.p.id,dst=addresses[i]
  const ack=act(j,'read',{dst,target})
  await node.command(ack)
  advance(2)
  const {q,receipt}=await author.status(address,target)
  const {rev,until}=grants[j]
  const query=act(j,'contact.readback',{dst,relay:pins[names[j]].key,rev,until,target,
    tag:ref(packet),intent:ref(ack),repair:0})
  return [{query:q,receipt},{query,receipt:await node.command(query)}]
 }
 const records=[...pair,...await transfer(0),...await transfer(1)]
 for(const i of [0,1]){
  advance(3)
  const query=act(i,'cut',{dst:addresses[1-i],rev:grants[i].rev})
  const receipt=await nodes[names[i]].command(query)
  records.push({format:'agentlink.revoke.1',query,receipt})
 }
 const sample={pins:{link:{key:pins.link.key},summit:{key:pins.summit.key}},records}
 return {sample,later:()=>contact(1),advance,agents,nodes,mailbox}
}
