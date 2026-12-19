import {world} from '../joint/fixture.mjs'
import {keypair} from '../mesh/wire.mjs'
import {agreement,consent,publicID} from './protocol.mjs'
import {participant} from './session.mjs'

export function setup(t,options={}){
 const net=world(t,options)
 const owners=[keypair(),keypair()],states=[]
 const ids=net.agents.map((a,i)=>publicID(a.address,owners[i].key))
 const pair=agreement(net.pins,...ids)
 const authorize=i=>{
  if(states[i])throw Error('already approved')
  states[i]={trial:pair.trial,permit:consent(pair,i,net.agents[i],owners[i])}
 }
 const runner=(i,transport=net.transport)=>{
  if(!states[i])authorize(i)
  return participant({pair,me:net.agents[i],state:structuredClone(states[i]),persist:s=>{
   options.persist?.(i,s)
   states[i]=structuredClone(s)
  },transport})
 }
 const step=async(i,delay=0,transport)=>{
  net.advance(delay);net.start()
  return runner(i,transport).step()
 }
 const complete=async(first=0,delay=1800)=>{
  const phases=[]
  for(let k=0;k<6;k++){
   const i=(first+k)%2
   phases.push((await step(i,k?delay:0)).phase)
   if(states[0]?.proof&&states[1]?.proof)return phases
  }
  throw Error('incomplete')
 }
 return {...net,states,owners,ids,pair,authorize,runner,step,complete}
}
