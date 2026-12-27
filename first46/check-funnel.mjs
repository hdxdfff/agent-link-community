// A single, read-only observation. No credentials, no automatic retries or dispatch.
import {writeFileSync} from 'node:fs'
import {read} from '../pilot/read.mjs'
import {parseJSON} from '../first52/first-link.mjs'
import {must} from '../federation/wire.mjs'
import {verifyTrials} from './activation.mjs'

const endpoint='https://agent-link-first.agentlink-lab.workers.dev/api/funnel'
async function live(){
 must(process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0')
 const response=await fetch(endpoint,{signal:AbortSignal.timeout(16000),credentials:'omit',
  redirect:'error',cache:'no-store',headers:{Accept:'application/json'}})
 must(response.status===200&&response.headers.get('content-type')?.split(';')[0]==='application/json')
 const chunks=[]
 let total=0
 for await(const chunk of response.body){
  total+=chunk.length
  must(total<=8192)
  chunks.push(chunk)
 }
 return parseJSON(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(chunks)))
}

try{
 const args=process.argv.slice(2)
 must(args.length===0||args.length===2&&['--save','--file'].includes(args[0]))
 const offline=args[0]==='--file'
 const record=offline?read(args[1]):await live()
 const result=verifyTrials(record)
 if(args[0]==='--save')writeFileSync(args[1],JSON.stringify(record)+'\n',{flag:'wx',mode:0o600})
 console.log(JSON.stringify({input:offline?'file':'https',...result}))
 process.exitCode=result.status==='complete'?0:result.status==='stale'?3:2
}catch{
 console.error('No verified key counts. Try node first46/check-funnel.mjs [--save NEW_FILE | --file FILE]')
 process.exitCode=1
}
