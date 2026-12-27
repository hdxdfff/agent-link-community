import {existsSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {isDeepStrictEqual as equal} from 'node:util'
import {must} from '../../mesh/wire.mjs'
import {localPair} from './local.mjs'
import {summarize} from './records.mjs'

export function rehearse(){
 const p=localPair(true)
 const {call,read,origins,hops}=p
 const files={},localObservations=[]
 let phase='review'
 try{
  // A real clock is not required. Only the test processes see this clock.
  for(let i=0;i<4;i++){
   phase=['normal','recover','cancel','withdraw'][i]
   const left='left/round'+i,right='right/round'+i
   let slot=left+'/slot.json'
   const t=p.start+120*i
   p.at(t)
   const start=hops().length
   const sent=()=>hops().slice(start)
   const checks=()=>sent().filter(m=>m==='ask'||m==='ack')
   call(['offer-wait',left,origins[0],'2'])
   call(['offer-visit',right,origins[1]])
   const host=call(['review',left,right+'/offer.json'])
   const visitor=call(['review',right,left+'/offer.json'])
   const {code}=host
   must(!host.commonNamespace&&!visitor.commonNamespace&&host.role==='reserve'&&visitor.role==='visit'&&visitor.code===code)
   const held=call(['reserve',left,code])
   must(held.phase==='reserved'&&held.workAuthorized===false)
   if(i>0){
    must(call(['share-slot',left,code]).pickupsRemaining===4)
    const saved=call(['fetch-slot',right,code])
    must(saved.signatureVerified&&saved.workAuthorized===false)
    slot=right+'/received-slot.json'
    must(equal(read(left+'/slot.json'),read(slot)))
   }
   if(i===3)must(call(['close',left]).phase==='closed')
   p.at(t+10)
   const note=call(['inspect',right,slot])
   must(note.signatureVerified&&note.granted===false&&note.liveStatusChecked===false)
   must(!existsSync(join(p.root,right,'approval.json'))&&sent().length===0)
   const visit=['visit',right,code,slot,'45']
   if(i===3){
    must(call(visit,2).includes('Unpaired visitor closed.'))
    must(call(['status',left]).phase==='closed'&&call(['status',right]).phase==='closed')
    call(['resume',right],1)
    must(checks().length===0)
    const folders=[left,right]
    for(const dir of folders)must(!existsSync(join(p.root,dir,'record.json')))
    files['withdrawn.json']={offers:folders.map(d=>read(d+'/offer.json')),
     closures:folders.map(d=>read(d+'/closure.json').closed)}
   }else{
    if(i===0){
     const wrong=(code[0]==='a'?'b':'a')+code.slice(1)
     call(['visit',right,wrong,slot,'45'],1)
     must(!existsSync(join(p.root,right,'approval.json'))&&sent().length===0)
     must(call(visit).bothClosuresVerified)
    }else{
     if(i===1)writeFileSync(join(p.root,'crash.in'),'after-ack',{flag:'wx',mode:0o600})
     call(visit,72)
     p.at(t+12)
     must(call(['status',left]).phase==='active')
     if(i===2)must(call(['close',left]).phase==='closed')
     const peer=call(['status',right])
     must(peer.phase==='complete'&&!peer.bothClosuresVerified)
     const prior=sent()
     if(i===1){
      must(call(['collect',right]).bothClosuresVerified)
      must(equal(sent(),[...prior,'closed']))
      must(call(['collect',right]).bothClosuresVerified&&sent().length===prior.length+1)
     }else{
      const note=call(['history',left,right+'/record.json',code])
      must(note.status==='cancelled'&&note.workAuthorized===false)
      must(call(['status',left]).phase==='closed')
      call(['resume',left],1)
      must(!existsSync(join(p.root,left,'receipt.json'))&&equal(prior,sent()))
      files['visitor.json']=read(right+'/record.json')
      files['stop.json']=read(left+'/closure.json')
     }
    }
    if(i<2){
     const status=call(['status',left])
     must(status.bothClosuresVerified)
     const receipt=read(left+'/receipt.json')
     must(equal(receipt,read(right+'/receipt.json')))
     must(status.transcript===call(['receipt',right+'/receipt.json',code]).summary)
     files['receipt-'+(i+1)+'.json']=receipt
    }
    must(equal(checks(),['ask','ack','ask','ack']))
   }
   localObservations.push({phase,requests:checks().filter(x=>x==='ask').length,
    acknowledgements:checks().filter(x=>x==='ack').length,
    interrupted:i===1||i===2})
  }
  phase='verify'
  return {files,report:{...summarize(files),localObservations}}
 }catch(e){throw Object.assign(e,{phase})}
 finally{p.dispose()}
}
