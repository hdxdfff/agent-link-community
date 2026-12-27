#!/usr/bin/env node
// Fresh operator processes inside a temporary directory. Only the public
// receipt can be exported, never the databases, keys, code or approvals.
import {mkdirSync,writeFileSync,readFileSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {must} from '../../mesh/wire.mjs'
import {digest,localVisit,verifyClosed} from '../protocol.mjs'
import {localPair} from './local.mjs'

const args=process.argv.slice(2)
const zh=args.includes('--zh')
const say=(english,chinese)=>console.log(zh?chinese:english)
function options(){
 const seen=new Set()
 let folder
 while(args.length){
  const arg=args.shift()
  must(!seen.has(arg)&&['--zh','--json','--save','--help'].includes(arg))
  seen.add(arg)
  if(arg==='--save'){
   folder=args.shift()
   must(folder&&!folder.startsWith('-')&&folder.trim()===folder)
  }
 }
 if(seen.has('--help'))must(!folder&&!seen.has('--json'))
 return {json:seen.has('--json'),help:seen.has('--help'),folder}
}
function rehearse(folder){
 if(folder)must(!lstatSync(folder,{throwIfNoEntry:false}))
 const p=localPair(true,'visitor')
 try{
  const {call,hops,origins}=p
  const h='left/check',v='right/check',slot=v+'/received-slot.json'
  call(['offer-local-host',h,origins[0],'1'])
  call(['offer-local-visit',v,origins[0]])
  const left=call(['review',h,v+'/offer.json'])
  const right=call(['review',v,h+'/offer.json'])
  const {code}=left
  must(digest(code)&&code===right.code&&left.protocol===localVisit&&right.protocol===localVisit)
  must(left.role==='reserve'&&right.role==='visit')
  must(call(['reserve',h,code]).workAuthorized===false)
  must(call(['share-slot',h,code]).pickupsRemaining===4)
  must(call(['fetch-slot',v,code]).workAuthorized===false)
  must(call(['inspect',v,slot]).granted===false&&hops().length===0)
  must(call(['visit',v,code,slot,'120']).bothClosuresVerified===true)
  must(call(['status',h]).bothClosuresVerified===true)
  const receipt=p.read(h+'/receipt.json')
  must(isDeepStrictEqual(receipt,p.read(v+'/receipt.json')))
  const result=verifyClosed(receipt.bundle,code,receipt.closures)
  must(result.signatures===17&&result.closures===2&&result.publicRelays===1)
  must(isDeepStrictEqual(hops(),['ready','ask','ack','pull','return','closed']))
  if(folder){
   mkdirSync(folder,{mode:0o700})
   const target=join(folder,'receipt.json')
   writeFileSync(target,JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600,flush:true})
   must(isDeepStrictEqual(receipt,JSON.parse(readFileSync(target,'utf8'))))
  }
  return {mode:'offline-rehearsal',protocol:localVisit,route:result.route,
   simulatedPublicRelays:1,publicConnections:0,checks:2,signatures:result.signatures,
   closures:result.closures,modelCalls:0,workAuthorized:false,independentOperatorConfirmed:false,
   ...(folder?{file:'receipt.json',code}:{})}
 }finally{p.dispose()}
}
try{
 const {json,help,folder}=options()
 if(help)console.log('node pilot/check/visit.mjs [--zh] [--save NEW_FOLDER] [--json]')
 else{
  const r=rehearse(folder)
  if(json)console.log(JSON.stringify(r))
  else{
   say('Offline visit  ·  one simulated host and a local visitor  ·  no public connections',
       '离线演练  ·  一个模拟等待节点和一台本机访客  ·  公网连接 0')
   say('One check each way. Both copies match. 17 signatures and 2 signed completions verified.',
       '两个方向各校验一次。双方回执一致，已核对 17 个签名和 2 份完成声明。')
   say('No model ran. Operator independence is unconfirmed. No live work authorized.',
       '模型调用 0，运营者独立性未确认，未授予线上任务权限。')
   if(folder){
    say('Keep this code separate from receipt.json for offline review.',
        '请将下方联调码与 receipt.json 分开保管，供离线复验。')
    console.log(r.code)
   }
  }
 }
}catch{
 console.error(zh?'演练未通过。检查 Node.js 版本、私有临时目录和新的导出路径。':
   'No result. Check Node.js, the private temp directory and a new export path.')
 process.exitCode=1
}
