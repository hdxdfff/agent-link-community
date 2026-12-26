import {readFileSync,lstatSync} from 'node:fs'
import {verify} from './federation/sdk.mjs'
import {audit,run} from './interop43/chain.mjs'
import {profile,native} from './genesis45/providers.mjs'
import {must} from './federation/wire.mjs'
const [op,file,api,model]=process.argv.slice(2)
const read=()=>{const s=lstatSync(file);must(s.isFile()&&s.size<64000);return JSON.parse(readFileSync(file))}
try{
 if(!op)console.log('https://agent-link-genesis.agentlink-lab.workers.dev/#join\nverify RECEIPT.json | native OUTPUT.json PROVIDER MODEL | audit INPUT.json PROVIDER MODEL')
 else if(op==='verify'&&process.argv.length===4){
  const p=verify(read())
  must(p.service==='checksum')
  console.log(JSON.stringify({request:p.id,address:'al44:'+p.key,signatures:8,independentOperator:null}))
 }else{
  must(process.argv.length===6)
  if(op==='audit')console.log(audit(read(),profile(api,model)))
  else{
   must(op==='native')
   const target=native(api,model)
   console.log(await run(file,target.adapter,target))
  }
 }
}catch(e){console.error('Stopped. Check signed file, provider, local configuration and output path.',e.status??'');process.exitCode=1}
