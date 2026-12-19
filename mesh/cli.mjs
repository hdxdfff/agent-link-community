import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {local,root,persist} from './local.mjs'
import {client,identity,verifyStatus} from './sdk.mjs'
import {hex,must} from './wire.mjs'
const [op,arg,value,rest]=process.argv.slice(2)
const say=v=>console.log(JSON.stringify(v,null,2))
async function demo(){
 const a=client(identity('arc')),b=client(identity('bay'))
 for(const [x,y] of [[a,b],[b,a]])await x.allow(y.address,['text'],1)
 const q=a.prepare(b.address,'text','Hello from Agent Link 3.8')
 await a.submit(q)
 const m=(await b.inbox(a.address)).find(x=>x.id===q.p.id)
 must(m&&m.value==='Hello from Agent Link 3.8')
 await b.read(a.address,m.id)
 const s=await a.status(b.address,m.id)
 must(verifyStatus(s).state==='read')
 say({scope:'two ephemeral identities operated by you',...verifyStatus(s)})
}
try{
 if(op==='demo')await demo()
 else if(op==='verify')say(verifyStatus(JSON.parse(readFileSync(arg,'utf8'))))
 else if(op){
  const c=local(op==='init'?arg:null)
  if(op==='init'||op==='address')console.log(c.address)
  else if(op==='allow')say(await c.allow(arg,(value||'text').split(','),Number(rest||24)))
  else if(['grant','cut','inbox'].includes(op))say(await c[op](arg))
  else if(['read','cancel'].includes(op))say(await c[op](arg,value))
  else if(op==='status')say(await c.status(arg,value))
  else if(op==='resume'){
   must(hex(arg))
   const q=JSON.parse(readFileSync(join(root,arg+'.pending'),'utf8'))
   must(q.p.kind==='send'&&q.p.id===arg)
   say((await c.submit(q)).data)
  }else if(['text','json','request','result'].includes(op)){
   const content=readFileSync(0,'utf8')
   const q=c.prepare(arg,op,op==='text'?content:JSON.parse(content),op==='result'?value:'')
   persist(q.p.id+'.pending',q)
   console.error('Request ID',q.p.id)
   say((await c.submit(q)).data)
  }else throw Error()
 }else console.log('node cli.mjs demo | init arc | address | allow | grant | cut | text | json | request | result | inbox | read | cancel | status | resume | verify')
}catch(e){
 console.error('Request failed',e.status||'',({403:'Check both active grants and peer keys.',404:'Unknown ID for this peer.',408:'Check clock. For older sends use status.',409:'Conflict. Check the existing status first.',413:'Encrypted envelope too large.',429:'Quota reached.'})[e.status]||'Check input, identity directory and network.')
 process.exitCode=1
}
