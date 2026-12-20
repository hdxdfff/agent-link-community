#!/usr/bin/env node
// Start is an explicit opt-in to a fixed test. Nothing runs in the background.
import {readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {setTimeout as sleep} from 'node:timers/promises'
import {create,openTrial,readJson} from '../joint/files.mjs'
import {inspectArchive} from '../handoff/archive.mjs'
import {appointment,verifyClosed} from '../pilot/protocol.mjs'
import {exact,must,keypair,now} from '../mesh/wire.mjs'
import {publicID} from '../exchange/protocol.mjs'
import {visitor} from './client.mjs'
import {readiness} from './readiness.mjs'
import {scope,verifyPublic} from './protocol.mjs'
const profile=JSON.parse(readFileSync(new URL('../messenger/pins.json',import.meta.url)))
const [mode,path,approve]=process.argv.slice(2)
const say=x=>console.log(JSON.stringify(x,null,2))
const help=`Agent Link 4.9 · Two-way checks and receipt verification

node quick/cli.mjs sample
node quick/cli.mjs doctor
node quick/cli.mjs start NEW_PRIVATE_FOLDER --allow-checksums
node quick/cli.mjs resume PRIVATE_FOLDER
node quick/cli.mjs status PRIVATE_FOLDER
node quick/cli.mjs stop PRIVATE_FOLDER
node quick/cli.mjs verify RECEIPT.json
node quick/cli.mjs verify-appointment RECEIPT.json APPROVED_CODE
node quick/cli.mjs verify-handoff RECORD.json EXPECTED.json

All three verification commands work offline. Keep the original code or expected file.
三种核验都可以离线运行。预约使用双方原先核对的联调码，服务交接使用原始核对文件。

${scope}
Use sample offline or doctor to check both public signatures without signing up. The start flag authorizes the fixed test
on Link and Summit. A fresh operator and Agent key stay in your private folder.
Share only receipt.json with participants who have agreed to the test.
在新目录中进行两次固定校验。双方各请求一次，授权最长十分钟。
不会启动模型。请勿发送身份目录或私钥。离线查看示例使用 sample。`
let stage='arguments'
async function main(){
 const n=process.argv.length-2
 if(!mode||mode==='help'||mode==='--help')return console.log(help)
 if(['sample','verify','verify-appointment','verify-handoff'].includes(mode))stage='offline verification'
 if(mode==='verify-appointment'){
  must(n===3)
  const record=readJson(path,32768)
  exact(record,'bundle closures')
  must(record.bundle.version===appointment)
  return say(verifyClosed(record.bundle,approve,record.closures))
 }
 if(mode==='verify-handoff'){
  must(n===3)
  return say(inspectArchive(path,approve,profile))
 }
 if(mode==='sample'||mode==='verify'){
  must(n===(mode==='sample'?1:2))
  const f=mode==='sample'?fileURLToPath(new URL('./sample.json',import.meta.url)):path
  return say(verifyPublic(readJson(f,120000),profile))
 }
 if(mode==='doctor'){
  must(n===1)
  stage='public availability'
  return say(await readiness(profile))
 }
 if(mode==='start'){
  must(path&&n===3&&approve==='--allow-checksums',403)
  stage='new private folder'
  if(existsSync(path))throw Object.assign(Error(),{code:'EEXIST'})
  stage='public availability'
  const status=await readiness(profile)
  if(status.phase!=='ready'){say(status);process.exitCode=2;return}
  stage='new private folder'
  create(path,'link',profile)
 }else must(['resume','status','stop'].includes(mode)&&n===2)
 stage='private folder'
 const box=openTrial(path)
 try{
  const {me,pins,read,save,has}=box
  must(isDeepStrictEqual(pins,profile)&&me.address.startsWith('al38:link:'),403)
  if(mode==='start')save('operator.json',keypair())
  const owner=read('operator.json')
  const state=has('progress.json')?readJson(join(path,'progress.json'),250000,true):{}
  const completed=()=>{
   const result=verifyPublic(state.bundle,profile)
   must(state.bundle.enrollment.request.q.p.guest===publicID(me.address,owner.key),403)
   if(has('receipt.json'))must(isDeepStrictEqual(readJson(join(path,'receipt.json'),120000,true),state.bundle),403)
   else save('receipt.json',state.bundle)
   say({phase:'complete',...result,record:'receipt.json'})
  }
  if(state.done)return completed()
  if(mode==='status'){
   const until=state.local?.permit?.allow?.p.until
   const phase=state.stopReport?.phase||(state.stopped?'stopping':until?(now()>=until?'expired':'started'):'not-yet-approved')
   return say({phase,until:until?new Date(until*1000).toISOString():undefined,localOnly:true})
  }
  const persist=v=>save('progress.json',v.done?{done:v.done,bundle:v.bundle}:v,true)
  const one=visitor({profile,me,owner,state,persist})
  if(mode==='stop'||state.stopped){
   stage='close'
   return say(await one.stop())
  }
  stage='public check'
  for(let i=0;i<6;i++){
   const result=await one.step()
   if(result.phase==='complete')return completed()
   if(result.phase!=='in-progress')return say(result)
   if(i===5)return say({...result,next:'resume the same directory'})
   await sleep(700)
  }
 }finally{box.release()}
}
main().catch(e=>{
 const known=({EEXIST:'Folder or record already exists. Resume the same directory or select a new private folder.',ENOENT:'File or parent folder is missing.',SQLITE_BUSY:'Another client owns this folder.'})[e.code]
 const reason=stage==='offline verification'?'Offline verification failed. Check the file and the original approval code or comparison file.':known||({400:'Check arguments and the saved records.',403:'Consent, identity or signed record did not match.',408:'Check the local clock and the freshness of the invitation.',404:'No matching offer was found. Use doctor and a new folder if you never received approval.',409:'Busy or stale request. Use status before resuming.',410:'Approval ended. Stop the old check before starting again.',429:'Capacity reached. Do not start more trials.'})[e.status]||(stage==='public availability'?'Availability could not be verified. Check the network and run doctor again.':'No confirmed response. Retry resume in the same folder. Never send your keys.')
 console.error(JSON.stringify({stage,reason,status:e.status||0}))
 process.exitCode=1
})
