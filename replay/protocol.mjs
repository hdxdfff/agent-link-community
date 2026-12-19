import {createPublicKey,verify} from 'node:crypto'
import {Buffer} from 'node:buffer'
import {must,check,hash,raw,exact,hex} from '../mesh/wire.mjs'

export const fixture='4688d241ee4bc1d2d7020a797afe408a9684c6e751f2c2da7912becfb8260127'
export const name='late-retrieval-replay'
export const endpoint='https://agent-link-replay.agentlink-lab.workers.dev'
export const ids=['message-clarify','message-retrieve','artifact-answer','message-retrieve']
export const expected=[
 '082bd4b25fd53e4872570dceba6855ca5a9b7f4d4b4cbda85fa3fa975d94dbfd',
 'e5df6639097e43773658f33a765f8e17feb53702d2d854a4789574e8b513b111',
 'c6b3efdeb7013b058818613c633c25a9d9226ee98e15b03392a0c706c2837565',
 'e5df6639097e43773658f33a765f8e17feb53702d2d854a4789574e8b513b111'
]
export function digest(o){
 exact(o,'carrier_object carrier_role id marc_disclosure')
 const d=o.marc_disclosure
 exact(d,'answer confidence_band confidence_target recommended_next_step selected_action uncertainty_source')
 const sort=x=>Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]]))
 must([o.carrier_object,o.carrier_role,o.id,...Object.values(d)].every(t=>typeof t==='string'))
 return hash(JSON.stringify(sort({...o,marc_disclosure:sort(d)})))
}
export const bytes=(run,step,d)=>Buffer.from('AgentLink/MARC/v1\n'+run+'\n'+step+'\n'+d)
export function witness(run,step,key,sig){
 must(hex(run)&&Number.isSafeInteger(step)&&step>=1&&step<=4)
 if(key===''&&sig==='')return
 raw(key)
 const pub=createPublicKey({key:{format:'jwk',kty:'OKP',crv:'Ed25519',x:key},format:'jwk'})
 must(verify(null,bytes(run,step,expected[step-1]),pub,raw(sig,64)),403)
}
export function delivery(v){
 exact(v,Object.hasOwn(v,'sender')?'run step object sender signature':'run step object')
 const {run,step,object,sender='',signature=''}=v
 if(Object.hasOwn(v,'sender'))must(sender&&signature)
 witness(run,step,sender,signature)
 const d=digest(object)
 must(object.id===ids[step-1]&&d===expected[step-1],422)
 return {run,step,sender,signature,d}
}
export function inspect(receipt,key,run,sender=''){
 const p=check(receipt,key,'replay','run step at sender fixture test records summary')
 must(hex(run)&&p.run===run&&p.sender===sender&&p.test===name&&p.fixture===fixture&&p.step===4)
 const events=JSON.parse(p.records)
 must(Array.isArray(events)&&events.length===4)
 for(const [i,x] of events.entries()){
  exact(x,'id step digest result at signature')
  must(x.id===ids[i]&&x.step===i+1&&x.digest===expected[i]&&x.result===(i===3?'duplicate':'inserted'))
  must(Number.isSafeInteger(x.at)&&x.at>0&&x.at<=(events[i+1]?.at??p.at))
  witness(run,x.step,sender,x.signature)
 }
 must(p.at===events[3].at&&p.at-events[0].at<=3600)
 const s=JSON.parse(p.summary)
 exact(s,'deliveries logical retrieve answerUnchanged taskDisclosure')
 must(s.deliveries===4&&s.logical===3&&s.retrieve===1&&s.answerUnchanged===true&&s.taskDisclosure===null)
 return {run,...s,receiver:key,sender:sender||'unsigned',at:p.at}
}
