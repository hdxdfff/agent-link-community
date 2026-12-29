#!/usr/bin/env node
// Dedicated trial relay only. No deployment, round creation, offer or grant.
import {createHash} from 'node:crypto'
import {lstatSync,readFileSync,realpathSync} from 'node:fs'
import {dirname,join,resolve,posix,win32} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {fileURLToPath} from 'node:url'

const root=dirname(fileURLToPath(import.meta.url))
// The reviewed dependency closure of the worker, its config generator and card verifier.
// Check the release ZIP separately. This guards a moved or mixed installation.
const sources=[
 'joint/evidence.mjs','mesh/agent.mjs','mesh/vendor/nacl-fast.cjs','mesh/wire.mjs',
 'pilot/client.mjs','pilot/files.mjs','pilot/meet-store.mjs','pilot/meet.mjs',
 'pilot/pickup.mjs','pilot/protocol.mjs','pilot/read.mjs','pilot/visitor.mjs',
 'pilot/worker.mjs','resident/protocol.mjs','resident/verify.mjs'
]
const fingerprint='ffb06a4e0659d5819ebb31e19e32b6489022d6b1d26a4be11245ad622bbd1300'
const hash=b=>createHash('sha256').update(b).digest('hex')
function need(ok){
 if(!ok)throw Error('invalid')
}
function local(file){
 need(realpathSync.native(file)===file)
 const stat=lstatSync(file)
 need(stat.isFile()&&stat.nlink===1&&stat.size>0&&stat.size<=131072)
 return stat
}
export function verifyFiles(){
 const list=sources.map(name=>{
  const path=join(root,name)
  const before=local(path),raw=readFileSync(path)
  need(raw.length===before.size)
  return [name,hash(raw)]
 })
 need(hash(JSON.stringify(list))===fingerprint)
 return sources.length
}

const labels=/^[a-z][a-z0-9-]{0,23}$/
const configName=label=>label?'wrangler.relay-'+label+'.json':'wrangler.json'
const codeRE=/(?:^|[\\/])pilot[\\/]worker\.mjs$/
function previousPath(s){
 return typeof s==='string'&&s.length<=4096&&/^[^\u0000-\u001f\u007f]+$/u.test(s)&&
   (posix.isAbsolute(s)||win32.isAbsolute(s))&&!s.split(/[\\/]/).includes('..')&&codeRE.test(s)
}
function validation(args){
 const [op,dir,value,flag]=args
 need(['check','relink','online'].includes(op)&&typeof dir==='string'&&dir.length>0&&
   !dir.startsWith('-')&&!/[\u0000-\u001f\u007f]/.test(dir))
 if(op==='online')need(args.length===4&&flag==='--own'&&typeof value==='string')
 else need(op==='check'&&args.length===2||args.length===3&&typeof value==='string'&&labels.test(value))
 return {op,dir:resolve(dir),value}
}

// Refuse redirects, partial/oversized bodies, ambiguous encodings and duplicate keys.
// Only the fixed card endpoint can be used. No operator proof goes over the wire.
async function card(url,transport){
 const r=await transport(url+'/v1/pilot/card',{method:'GET',credentials:'omit',redirect:'error',
  cache:'no-store',signal:AbortSignal.timeout(12000),headers:{Accept:'application/json'}})
 const type=r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
 if(r.status!==200||r.redirected||type!=='application/json'||!r.body||
    Number(r.headers.get('content-length')??0)>2048){
  await r.body?.cancel()
  need(false)
 }
 let count=0
 const chunks=[]
 for await(const chunk of r.body){
  count+=chunk.byteLength
  need(count<=2048)
  chunks.push(chunk)
 }
 const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(chunks))
 const data=JSON.parse(raw)
 need(JSON.stringify(data)===raw)
 return data
}

export async function relayCheck(args,transport=fetch){
 let stage='usage'
 try{
  const {op,dir,value}=validation(args)
  stage='runtime'
  const files=verifyFiles()
  const {read,directory,station,save}=await import('./pilot/files.mjs')
  const {raw,exact,check,stamp,id,now}=await import('./mesh/wire.mjs')
  const {cardIdentity,validOrigin}=await import('./pilot/protocol.mjs')
  stage='profile'
  need(realpathSync.native(dir)===dir&&directory(dir)===dir)
  const file=name=>join(dir,name)
  const get=name=>{local(file(name));return read(file(name),true,true)}
  const node=get('node.json')
  const target=station(node)
  const hasPin=!!lstatSync(file('relay.json'),{throwIfNoEntry:false})
  const pinned=hasPin?get('relay.json'):null
  if(hasPin){
   exact(pinned,'url key owner')
   validOrigin(pinned.url)
   raw(pinned.key)
   need(pinned.owner===node.owner&&pinned.key!==node.owner&&new URL(pinned.url).hostname.split('.')[0]===node.script)
  }
  const inspect=name=>{
   const cfg=get(name)
   // A previous runtime path is data only. Never resolve, stat or open that path.
   need(previousPath(cfg.main)&&isDeepStrictEqual(cfg,{...target,main:cfg.main}))
   return cfg.main===target.main
  }
  stage='config'
  const original=inspect('wrangler.json')
  const current=op==='check'&&value?inspect(configName(value)):original
  if(op==='relink'){
   need(!original)
   stage='destination'
   need(!lstatSync(file(configName(value)),{throwIfNoEntry:false}))
  }
  if(op==='online'){
   stage='origin'
   validOrigin(value)
   need(new URL(value).hostname.split('.')[0]===node.script&&(!pinned||pinned.url===value))
   need(process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0')
  }
  stage='operator'
  // A local, single-use self-check. No key, signature or challenge in output.
  const owner=get('operator.key')
  exact(owner,'key secret')
  need(owner.key===node.owner)
  const nonce=id()
  const signed=stamp(owner,'trial.self',{id:nonce})
  need(check(signed,node.owner,'trial.self','id').id===nonce)
  const base={operation:op,runtimeFiles:files,localKeyChecked:true,previousPin:!!pinned,
    originalCurrent:original,deployments:0,newRounds:0,grants:0,modelCalls:0,authorization:'none',
    independentOperatorConfirmed:false,configWritten:false,networkRequests:0,cardVerified:false}
  if(op==='online'){
   stage='card'
   const remote=cardIdentity(await card(value,transport))
   need(remote.kind==='trial.card'&&remote.name===node.name&&remote.operator===node.owner&&
     remote.origin===value&&Math.abs(now()-remote.at)<=45&&(!pinned||pinned.key===remote.key))
   return {...base,state:pinned?'relay-matched':'first-observation',networkRequests:1,cardVerified:true,
     signedAt:new Date(remote.at*1000).toISOString(),versionAttested:false}
  }
  if(op==='check')return {...base,state:current?'config-current':'relink-required',
   config:configName(value),configCurrent:current}
  stage='write'
  need(!inspect('wrangler.json')&&verifyFiles()===files)
  save(file(configName(value)),target)
  need(inspect(configName(value))&&!inspect('wrangler.json'))
  return {...base,state:'config-written',config:configName(value),configWritten:true,configCurrent:true}
 }catch{
  throw Object.assign(Error('Relay check stopped'),{stage})
 }
}

const help=[
 'node relay.mjs check PROFILE [LABEL] [--zh] [--json]',
 'node relay.mjs relink PROFILE NEW_LABEL [--zh] [--json]',
 'node relay.mjs online PROFILE OWN_HTTPS_ORIGIN --own [--zh] [--json]'
].join('\n')
function hint(stage,zh){
 const messages={
  usage:['Use one command. Labels use 1–24 lowercase letters, digits or hyphens and begin with a letter.',
   '一次只运行一个命令。标签使用 1 至 24 位小写字母、数字或短横线，以字母开头。'],
  runtime:['Check Node.js with SQLite and re-extract the verified ZIP to a fresh location.',
   '检查 Node.js 和 SQLite 支持，核对原包后解压到新目录。'],
  profile:['Use the original private directory for a dedicated public relay. Check its local permissions and saved pin.',
   '使用独立公网试验节点的原私有目录，核对本机权限和已固定的节点身份。'],
  config:['Check the original configuration and label. Only a path move is supported. Keep any custom bindings separate.',
   '检查原配置和标签。只支持安装位置变化。自定义绑定须单独核对。'],
  destination:['Keep the existing file. Check its label or choose a fresh one.',
   '保留现有文件。核对已有标签或选用新标签。'],
  operator:['The operator key and profile did not verify. Recover the original private profile locally.',
   '运营者密钥与资料未核对通过。请在本机恢复原有私有目录。'],
  origin:['Use your exact HTTPS root with the original script name, matching any previous pin. No request made.',
   '请使用原脚本对应的 HTTPS 根地址，与已有固定地址一致。尚未发出请求。'],
  card:['No verified match. Check the relay, clock and pinned identity. Keep the original pin.',
   '未核实节点身份。检查地址、时钟和原固定身份，保留原记录。'],
  write:['New configuration not confirmed. Keep both files and inspect before any deployment.',
   '尚未确认新配置。保留已有文件，核对后再考虑部署。']
 }
 return (messages[stage]||messages.usage)[zh?1:0]
}
function describe(result,zh){
 const t=(en,cn)=>zh?cn:en
 const lines=[t('Operator key and local runtime checked.','运营者密钥与本机程序已核对。')]
 const add=(en,cn)=>lines.push(t(en,cn))
 if(result.state==='relink-required'){
  add('This configuration still points to another installation. Do not deploy it.',
      '配置仍指向其他安装位置。请勿用它部署。')
  add('Keep the original. Create a new config with relink and a new label.',
      '保留原件。用 relink 和新标签生成另一份配置。')
 }else if(result.networkRequests){
  add(result.previousPin?'Fresh signed relay card matches the saved identity.':'First signed card matches this operator. No earlier relay pin.',
      result.previousPin?'新签名卡与已固定的节点一致。':'首次读取的签名卡与本方运营者一致，尚无旧节点记录可比较。')
  lines.push('UTC  '+result.signedAt)
  add('One GET. No offer, pin or version confirmation.','仅查询一次。未发出提议，未写入身份记录，未确认线上版本。')
  if(!result.originalCurrent)add('The original configuration still points elsewhere.','原配置仍指向其他位置。')
 }else{
  if(result.configWritten)add('A separate configuration was written. The original is unchanged.',
                              '已另存配置。原配置保持不变。')
  add('Current runtime file verified for '+result.config,'已核实当前程序入口，配置文件为 '+result.config)
  add('Check your account and dry-run this exact configuration before deployment.',
      '部署前请确认云账号，并用这份配置进行试构建。')
 }
 add('No deployment, trial, model call or access granted.','未部署、未开启联调、未调用模型、未授予权限。')
 return lines.join('\n')
}
async function main(raw){
 const zh=raw.includes('--zh'),json=raw.includes('--json')
 const args=raw.filter(s=>s!=='--zh'&&s!=='--json')
 if(args.length+Number(zh)+Number(json)!==raw.length)args.length=0
 if(args.length===1&&args[0]==='--help'&&!json)return console.log(help)
 try{
  const result=await relayCheck(args,fetch)
  console.log(json?JSON.stringify(result):describe(result,zh))
  if(result.state==='relink-required')process.exitCode=2
 }catch(e){
  const stage=e.stage||'usage'
  console.error(json?JSON.stringify({state:'unconfirmed',stage,authorization:'none'}):
   hint(stage,zh)+(stage==='usage'?'\n'+help:''))
  process.exitCode=1
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main(process.argv.slice(2))
