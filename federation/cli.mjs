import {mkdirSync,lstatSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {homedir} from 'node:os'
import {keypair,must,hex} from './wire.mjs'
import {client,verify} from './sdk.mjs'
import {signTrial} from './claim.mjs'
const [op,arg='east',path]=process.argv.slice(2)
const dir=resolve(process.env.AL37_HOME||join(homedir(),'.agent-link37'))
function protect(file,folder=false){
 const stat=lstatSync(file)
 must((folder?stat.isDirectory():stat.isFile())&&!stat.isSymbolicLink()&&(process.platform==='win32'||!(stat.mode&0o077)))
}
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const save=(path,value)=>writeFileSync(path,JSON.stringify(value),{mode:0o600,flag:'wx'})
try{
 if(op==='verify'){
  const p=verify(read(arg))
  console.log('Verified',p.service,p.id,'from',p.key)
 }else if(op==='proof'){
  protect(dir,true);protect(join(dir,'key'))
  const claim=signTrial(read(join(dir,'key')),read(process.argv[5]),arg,Number(path))
  console.log('/agent-link federation\n'+JSON.stringify(claim))
 }else if(['try','start','resume'].includes(op)){
  mkdirSync(dir,{recursive:true,mode:0o700});protect(dir,true)
  const file=join(dir,'key')
  if(!existsSync(file))save(file,keypair())
  protect(file)
  const key=read(file),api=client(key,arg)
  let q
  if(op==='resume'){
   must(hex(path));q=read(join(dir,path+'.pending'))
  }else{
   q=api.create()
   save(join(dir,q.p.id+'.pending'),q)
  }
  console.log('Resume this request within 15 minutes with node cli.mjs resume',arg,q.p.id)
  const t=await api.start(q)
  if(op==='start')console.log('Remote answer checked. Confirmation is pending.')
  else{
   const out=join(dir,q.p.id+'.json')
   const proof=await api.finish(t)
   if(!existsSync(out))save(out,proof)
   must(verify(read(out)).id===q.p.id)
   console.log('Confirmed',q.p.id,'in',out)
  }
 }else console.log('node cli.mjs try [east|west]  ·  start [east|west]  ·  resume SIDE ID  ·  verify FILE')
}catch(e){
 console.error('Exchange failed.',({403:'Check consent, pins and scope.',408:'Request expired.',409:'Conflicting delivery. Retry the same ID.',429:'Trial budget reached. Try later.'})[e.status]||'Check the client version, file permissions, network and proof.')
 process.exitCode=1
}
