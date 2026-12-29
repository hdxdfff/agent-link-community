// A single, read-only observation. No credentials, no automatic retries or dispatch.
import {writeFileSync} from 'node:fs'
import {read} from '../pilot/read.mjs'
import {parseJSON} from '../first52/first-link.mjs'
import {must} from '../federation/wire.mjs'
import {verifyObservation} from './freshness.mjs'
import {directoryHistory} from './directory-history.mjs'

const endpoint='https://agent-link-first.agentlink-lab.workers.dev/api/directory-health'
async function live(){
 must(process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0')
 const response=await fetch(endpoint,{signal:AbortSignal.timeout(16000),credentials:'omit',
  redirect:'error',cache:'no-store',headers:{Accept:'application/json'}})
 must(response.status===200&&response.headers.get('content-type')?.split(';')[0]==='application/json')
 const chunks=[]
 let total=0
 for await(const chunk of response.body){
  total+=chunk.length
  must(total<=4096)
  chunks.push(chunk)
 }
 return parseJSON(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(chunks)))
}

async function main(args){
 if(args[0]==='--history'){
  must(args.length>=2&&args.length<=513)
  const report=directoryHistory(args.slice(1).map(file=>read(file,false,true)))
  console.log(JSON.stringify(report))
  return
 }
 must(args.length===0||args.length===2&&['--save','--file'].includes(args[0]))
 const offline=args[0]==='--file'
 const record=offline?read(args[1]):await live()
 const result=verifyObservation(record)
 if(args[0]==='--save')writeFileSync(args[1],JSON.stringify(record)+'\n',{flag:'wx',mode:0o600})
 console.log(JSON.stringify({input:offline?'file':'https',...result}))
 process.exitCode=result.status==='current'?0:result.status==='due'?2:3
}

try{
 await main(process.argv.slice(2))
}catch{
 console.error('No verified observation. Try node first46/check-directory.mjs [--save NEW_FILE | --file FILE | --history FILE ...]')
 process.exitCode=1
}
