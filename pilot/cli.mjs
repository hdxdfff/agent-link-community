#!/usr/bin/env node
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {join} from 'node:path'
import {read,save,station,createNode,createVisitor,offerFromLocal,offer,directory} from './files.mjs'
import {verifyAfterClose} from './after-close.mjs'
import {exact,must} from '../mesh/wire.mjs'
import {verifyClosed,scheduled} from './protocol.mjs'
import {trialAction} from './trial-action.mjs'
import {privateCode} from './private-input.mjs'

const argv=process.argv.slice(2)
const [op,path]=argv
const args=(n,max=n)=>must(argv.length>=n&&argv.length<=max)
const hidden=argv.includes('--private')
const say=data=>console.log(JSON.stringify(data,hidden?(k,v)=>k==='code'?undefined:v:null,2))
async function resolveInput(){
 if(!hidden)return
 must(argv.filter(x=>x==='--private').length===1&&path&&!path.startsWith('-'))
 const slot=argv.indexOf('--private')
 if(['history','verify'].includes(op)){
  args(4)
  must(slot===3)
 }else if(['status','close','resume','collect','slot-status','inspect'].includes(op)){
  args(op==='inspect'?4:3)
  must(slot===argv.length-1)
  argv.pop()
  return
 }else{
  must(['receipt','reserve','share-slot','fetch-slot','run','host','visit'].includes(op)&&slot===2)
  if(op==='visit')args(4,5)
  else if(op==='run'||op==='host')args(3,4)
  else args(3)
 }
 // argv is a local copy. Never put private values back into process.argv.
 argv[slot]=await privateCode(false)
}
const help=[
 'Paste one original comparison code when prompted. Input is hidden. Keep it out of shell history.',
 'node pilot/cli.mjs sample',
 'node pilot/cli.mjs sample-appointment',
 'node pilot/cli.mjs init NEW_OPERATOR_DIR NAME',
 'node pilot/cli.mjs init-local NEW_PRIVATE_DIR NAME',
 'node pilot/cli.mjs offer-local-host HOST/NEW_ROUND OWN_ORIGIN WAIT_HOURS_1_TO_12',
 'node pilot/cli.mjs offer-local-visit LOCAL/NEW_ROUND AGREED_HOST_ORIGIN',
 'node pilot/cli.mjs offer OPERATOR/NEW_ROUND OWN_ORIGIN',
 'node pilot/cli.mjs offer-wait OPERATOR/NEW_ROUND OWN_ORIGIN WAIT_HOURS_1_TO_12',
 'node pilot/cli.mjs offer-visit OPERATOR/NEW_ROUND OWN_ORIGIN',
 'node pilot/cli.mjs reserve OPERATOR/ROUND --private',
 'node pilot/cli.mjs share-slot HOST/ROUND --private',
 'node pilot/cli.mjs slot-status HOST/ROUND',
 'node pilot/cli.mjs fetch-slot VISITOR/ROUND --private',
 'node pilot/cli.mjs inspect OPERATOR/ROUND SLOT.json',
 'node pilot/cli.mjs visit OPERATOR/ROUND --private SLOT.json [30..600 seconds]',
 'node pilot/cli.mjs collect OPERATOR/ROUND',
 'node pilot/cli.mjs history HOST/ROUND VISITOR_RECORD.json --private',
 'node pilot/cli.mjs receipt RECEIPT.json --private',
 'node pilot/cli.mjs review OPERATOR/ROUND PARTNER_OFFER.json',
 'node pilot/cli.mjs run OPERATOR/ROUND --private [30..600 seconds]',
 'node pilot/cli.mjs host OPERATOR/ROUND --private [30..600 seconds]',
 'node pilot/cli.mjs resume OPERATOR/ROUND',
 'node pilot/cli.mjs status OPERATOR/ROUND',
 'node pilot/cli.mjs close OPERATOR/ROUND',
 'node pilot/cli.mjs verify MY_RECORD.json THEIR_RECORD.json --private'
].join('\n')
function compare(a,b,code){
 for(const r of [a,b])exact(r,'bundle closed')
 must(isDeepStrictEqual(a.bundle,b.bundle),403)
 const closures=[a.closed,b.closed].sort((x,y)=>x.p.side-y.p.side)
 say(verifyClosed(a.bundle,code,closures))
}
async function main(){
 await resolveInput()
 const [,,arg,extra]=argv
 if(!op||op==='help'||op==='--help'){console.log(help);return}
 if(op==='sample-appointment'){
  args(1)
  const record=read(fileURLToPath(new URL('./appointment.json',import.meta.url)))
  return say(verifyClosed(record.bundle,'1d35a9d9d2be603cfe0dbaa286d2dc80c34a3adccff4db5a9de4db0927b32193',record.closures))
 }
 if(op==='sample'){
  args(1)
  const sample=read(fileURLToPath(new URL('./sample.json',import.meta.url)))
  return say(verifyClosed(sample.bundle,sample.code,sample.closures))
 }
 if(op==='history'){
  args(4)
  // This path must never open an operator key, lock, database or connection.
  const dir=directory(path),local={}
  for(const name of ['offer','approval','slot','closing','closure'])local[name]=read(join(dir,name+'.json'),true,true)
  return say(verifyAfterClose(local,read(arg,false,true),extra))
 }
 if(op==='receipt'){
  args(3)
  const r=read(path)
  exact(r,'bundle closures')
  must(scheduled(r.bundle.version),403)
  return say(verifyClosed(r.bundle,arg,r.closures))
 }
 if(op==='verify'){args(4);return compare(read(path),read(arg),extra)}
 if(op==='init'){args(3);return say(createNode(path,arg))}
 if(op==='init-local'){args(3);return say(createVisitor(path,arg))}
 if(op==='offer-local-visit'){args(3);return say(offerFromLocal(path,arg))}
 if(op==='config'){
  args(3,4)
  save(arg,station(read(path),extra))
  return say({written:arg})
 }
 if(op==='offer'){args(3);return say(await offer(path,arg))}
 if(op==='offer-wait'||op==='offer-local-host'){
  args(4)
  must(/^(?:[1-9]|1[012])$/.test(extra))
  return say(await offer(path,arg,fetch,Number(extra)*3600,op==='offer-local-host'))
 }
 if(op==='offer-visit'){args(3);return say(await offer(path,arg,fetch,0))}
 return trialAction(argv,say)
}
try{await main()}catch(e){
 if(op==='history'){
  console.error('Offline evidence mismatch or incomplete files. Keep the local stop in force.')
 }else console.error('Operator trial not confirmed.',({400:'Check the command and the public files.',403:'Check identities, signatures and the original comparison code.',404:'Record not found.',408:'Check clock.',409:'Trial conflict. Inspect status.',410:'Approval window closed.',429:'Trial limit reached.'})[e.status]||
  ({ENOENT:'File not found.',EEXIST:'Choose a fresh directory or output file.',ERR_SQLITE_ERROR:'Close the other local client first.'})[e.code]||'Check the directory and node connection.')
 if(['run','host','resume','reserve','visit'].includes(op))console.error('Use status to verify current state. Resume reuses the original signed approval. Close to end it.')
 if(op==='fetch-slot')console.error('Check for received-slot.json before retrying. Ask the host to check slot-status. Fetch never signs a visit.')
 if(op==='share-slot')console.error('Use slot-status to check the original reservation. Repeating share-slot cannot extend it or reset its allowance.')
 process.exitCode=1
}
