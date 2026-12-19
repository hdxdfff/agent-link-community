import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {local,root} from '../mesh/local.mjs'
import {pins} from '../mesh/sdk.mjs'
import {must} from '../mesh/wire.mjs'
import {resident} from './sdk.mjs'
import {inspect,model} from './protocol.mjs'
const [op,dst,arg,mode,delay]=process.argv.slice(2)
const engine=x=>x==='llama'?model:x
const say=x=>console.log(JSON.stringify(x,null,2))
try{
 if(op==='verify'){
  const data=readFileSync(dst)
  must(data.length<=30000)
  say(inspect(JSON.parse(data),pins,arg))
 }else if(!op||op==='help'){
  console.log('Set AL38_PEERS and AL38_HOME as for Messenger. Parameters after each command:')
  console.log('peek | list PEER\nenable PEER sha256|llama [seconds]\npost PEER TICKET sha256|llama [delay] < question.txt\nget | stop PEER TICKET\nexport PEER TICKET NEW_FILE\nverify FILE TICKET')
  console.log('Cloud tasks are plaintext at both relays. Do not include credentials or private content. Exports include the input and the response.')
 }else{
  const c=local(),me=JSON.parse(readFileSync(join(root,'key'),'utf8'))
  must(me.address===c.address&&me.homeKey)
  const api=resident(me)
  if(op==='list'||op==='peek')say(await api[op](dst))
  else if(op==='enable')say(await api.enable(dst,engine(arg),Number(mode||900)))
  else if(op==='post')say(await api.post(dst,arg,engine(mode),readFileSync(0,'utf8'),Number(delay||30)))
  else if(op==='stop')say(await api.stop(dst,arg))
  else if(op==='get'||op==='export'){
   const {bundle,...item}=await api.get(dst,arg)
   if(op==='export'){
    must(bundle&&mode,409)
    const info=inspect(bundle,pins,arg)
    writeFileSync(mode,JSON.stringify(bundle,null,2)+'\n',{flag:'wx',mode:0o600})
    say(info)
   }else say({...item,output:bundle?.answer.p.output})
  }else throw Error()
 }
}catch(e){
 console.error('Cloud request rejected.',e.status||'',({403:'Check grants, signer and operator pins.',404:'Check peer, ticket and service availability.',408:'Check system time.',409:'Check the current ticket and status before resubmitting.',410:'Expired or inactive.',429:'Quota reached.'})[e.status]||'Check inputs, identity, output path and network.')
 process.exitCode=1
}
