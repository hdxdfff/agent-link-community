// Developer Kit. Trial, read-only directory checks and public posting have separate commands.
// The publisher's ZIP digest must be checked separately, before running this file.
import {constants,closeSync,fstatSync,lstatSync,mkdirSync,opendirSync,openSync,readSync,readdirSync,realpathSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const bundled='cb1c4cf8a263e955d70f72f17ddedfb6b7c3931beb88abbeb82db96d7e0cdda0'
const root=dirname(fileURLToPath(import.meta.url))
const hash=b=>createHash('sha256').update(b).digest('hex')
const ensure=(v,kind='evidence')=>{if(!v)throw Error(kind)}
const text=(zh,en,cn)=>zh?cn:en
const files=['original.json','complete.json','cancel.json']
const canonical=p=>process.platform==='win32'?p.toLowerCase():p
function local(p){
 const absolute=resolve(p)
 ensure(canonical(realpathSync.native(absolute))===canonical(absolute))
 if(process.platform==='win32')ensure(/^[A-Za-z]:\\/.test(absolute))
}
function read(p,limit,allowEmpty=false){
 const a=lstatSync(p)
 ensure(a.isFile()&&a.nlink===1&&(allowEmpty||a.size>0)&&a.size<=limit)
 local(p)
 const fd=openSync(p,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0))
 try{
  const b=fstatSync(fd)
  ensure(a.dev===b.dev&&a.ino===b.ino&&b.nlink===1&&b.isFile()&&b.size===a.size)
  const bytes=Buffer.alloc(b.size+1)
  let pos=0
  while(pos<bytes.length){
   const n=readSync(fd,bytes,pos,bytes.length-pos,null)
   if(!n)break
   pos+=n
  }
  ensure(pos===b.size)
  return bytes.subarray(0,pos)
 }finally{closeSync(fd)}
}
function verifyKit(){
 const bytes=read(join(root,'BUNDLED.sha256'),32768)
 ensure(hash(bytes)===bundled)
 const lines=bytes.toString('utf8').trimEnd().split('\n')
 for(const line of lines){
  const name=line.slice(66)
  // Pinned Python package markers can be empty. Evidence may never be empty.
  ensure(hash(read(join(root,name),200000,true))===line.slice(0,64))
 }
 return lines.length
}
function snapshot(dir){
 local(dir)
 ensure(lstatSync(dir).isDirectory())
 const names=readdirSync(dir)
 ensure(names.length===3&&files.every(name=>names.includes(name)))
 return files.map((name,i)=>hash(read(join(dir,name),i===0?512:32768)))
}
function validName(value){
 return typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(value)&&
  !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]|a2a|beacon|assistant|local|operator|connect|templates|http|index|exchange)$/i.test(value)
}
function usage(zh){
 return text(zh,'Use Node.js 22.23+. Trials and directory reads are separate. Only --publish-listing can create an issue, after confirmation.',
  '请使用 Node.js 22.23+。试用和目录查询分开。只有 --publish-listing 能在确认后创建公开议题。')+'\n'+
 ['node start.mjs','node start.mjs --live my-trial','node start.mjs --check my-trial ORIGINAL_SHA256',
  'node start.mjs --examples my-code','node start.mjs --connect my-agent [--draft GITHUB_LOGIN ROLE]',
  'node start.mjs --reopen my-agent RECORDS_SHA256','node start.mjs --operator','node start.mjs --meet',
  'node start.mjs --services','node start.mjs --services my-history [--keep | SAVED_SHA256]',
  'node start.mjs --exchange my-service','node start.mjs --receipt my-service ORIGINAL_SHA256',
  'node start.mjs --peer help',
  'node start.mjs --review my-agent RECORDS_SHA256','node start.mjs --directory my-agent RECORDS_SHA256',
  'node start.mjs --track my-agent RECORDS_SHA256 [ISSUE_NUMBER]',
  'node start.mjs --issue my-agent RECORDS_SHA256 ISSUE_NUMBER','node start.mjs --publish-listing my-agent RECORDS_SHA256']
  .map(s=>s+(zh?' --zh':'')).join('\n')+'\n'+
 text(zh,'Use one new local name, for example my-trial. Use --json for scripts.',
  '使用本机新目录名，例如 my-trial。脚本可加 --json。')
}

function parse(input){
 const zh=input.includes('--zh'),json=input.includes('--json')
 const args=input.filter(a=>!['--zh','--json'].includes(a))
 ensure(input.length===args.length+Number(zh)+Number(json)&&!(zh&&json),'usage')
 const [action='sample',name,pin]=args
 if(!args.length||args.length===1&&['--help','--operator','--meet','--services'].includes(action))return {action,zh,json}
 if(action==='--peer'){
  if(args.length===2&&name==='help')return {action,steps:['help'],zh,json}
  const [,,folder,flag]=args
  const flags={share:'--private',reserve:'--agreed','share-slot':'--agreed',visit:'--agreed',resume:'--agreed'}
  const ops=['address','share','receive','state','stop','reserve','share-slot','slot-status',
    'fetch-slot','inspect','visit','status','resume','collect','close','verify']
  ensure(ops.includes(name)&&typeof folder==='string','usage')
  const parts=folder.split('/')
  ensure(parts.length===2&&parts.every(validName)&&args.length===(flags[name]?4:3)&&
    flag===flags[name],'usage')
  return {action,steps:args.slice(1),zh,json}
 }
 ensure(validName(name),'usage')
 if(action==='--exchange'||action==='--receipt'){
  ensure(action==='--exchange'?args.length===2:
   args.length===3&&/^[0-9a-f]{64}$/.test(pin),'usage')
  return {action,name,pin,zh,json}
 }
 if(action==='--services'){
  ensure(args.length===2||args.length===3&&(pin==='--keep'||/^[0-9a-f]{64}$/.test(pin)),'usage')
  return {action,name,pin,zh,json}
 }
 if(['--review','--directory','--track','--issue','--publish-listing'].includes(action)){
  const numbered=action==='--issue'||action==='--track'&&args.length>3
  ensure(args.length===(numbered?4:3)&&/^[0-9a-f]{64}$/.test(pin)&&
   (!numbered||/^[1-9][0-9]{0,9}$/.test(args[3]))&&
   (action!=='--publish-listing'||!json),'usage')
  return {action,zh,json,name,pin,issue:args[3]}
 }
 if(action==='--connect'&&args.length===5&&pin==='--draft'){
  const [,,,login,role]=args
  ensure(/^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/.test(login)&&
   ['messaging','research','development','operations'].includes(role),'usage')
  return {action,zh,json,name,draft:{login,role}}
 }
 ensure((['--live','--connect','--examples'].includes(action)&&args.length===2)||
  (['--check','--reopen'].includes(action)&&args.length===3&&/^[0-9a-f]{64}$/.test(pin)),'usage')
 return {action,zh,json,name,pin}
}

// Never reuse a trial folder. Keep the same local directory across async steps.
function newFolder(name){
 local(process.cwd())
 const dir=resolve(name)
 try{mkdirSync(dir,{mode:0o700})}catch{throw Error('exists')}
 const first=lstatSync(dir)
 const check=()=>{
  local(dir)
  const st=lstatSync(dir)
  ensure(st.isDirectory()&&first.isDirectory()&&st.dev===first.dev&&st.ino===first.ino)
 }
 check()
 return (file,bytes)=>{
  check()
  const dest=join(dir,file)
  writeFileSync(dest,bytes,{flag:'wx',mode:0o600,flush:true})
  check()
  ensure(read(dest,200000).equals(bytes))
 }
}

function copyExamples(name){
 const put=newFolder(name)
 const examples=['my-agent.mjs','my_agent.py']
 const client=['first-link.mjs','first_link.py','example.json']
 for(const file of [...client,...examples]){
  const source=join(root,client.includes(file)?'connect':'templates',file)
  put(file,read(source,200000))
 }
 return {source:'templates',files:[...client,...examples],publicConnections:0,codeExecuted:false,authorization:'none'}
}

function recordsPin(proof,listing){
 return hash(JSON.stringify(['AgentLink/ConnectFiles/1',hash(proof),listing?hash(listing):null]))
}
function connectionSnapshot(dir){
 local(dir)
 ensure(lstatSync(dir).isDirectory())
 const names=readdirSync(dir).sort()
 const draft=names.length===2
 ensure(names.join(',')===(draft?'listing.json,proof.json':'proof.json'))
 const proof=read(join(dir,'proof.json'),16384)
 const listing=draft?read(join(dir,'listing.json'),6499):null
 return {pin:recordsPin(proof,listing),proof,listing}
}

async function connection({action,name,pin,draft},count){
 const sdk=await import(pathToFileURL(join(root,'connect','first-link.mjs')).href)
 const live=action==='--connect',dir=resolve(name)
 const decode=bytes=>sdk.parseJSON(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes))
 const encode=value=>Buffer.from(JSON.stringify(value)+'\n')
 let calls=0
 if(live){
  const example=sdk.verifyTrial(decode(read(join(root,'connect','example.json'),16384)))
  ensure(example.verified&&example.signatures===10)
  const put=newFolder(name)
  const result=await sdk.runTrial({draft,answer:challenge=>{
   ensure(++calls===1&&/^[a-f0-9]{32}$/.test(challenge))
   return sdk.checksum(challenge)
  }})
  ensure(calls===1&&result.summary.verified&&result.summary.signatures===10)
  const proof=encode(result.data),listing=draft?encode(result.draft):null
  put('proof.json',proof)
  if(listing)put('listing.json',listing)
  // Pin what we just received, independently of the files on disk.
  pin=recordsPin(proof,listing)
 }
 const files=connectionSnapshot(dir)
 ensure(files.pin===pin)
 const proof=decode(files.proof),report=sdk.verifyTrial(proof)
 ensure(report.verified&&report.signatures===10)
 let posting='not-requested',submitBy
 if(files.listing){
  const claim=decode(files.listing)
  const review=sdk.reviewDraft(proof,claim,draft?.login??claim.claim.p.login)
  ensure(!draft||draft.role===review.role)
  const {attempted}=await import('./listing-flow.mjs')
  posting=attempted(pin)?'check-original':review.posting
  submitBy=review.submitBy
 }
 ensure(connectionSnapshot(dir).pin===pin)
 return {format:'AgentLink/ConnectCheck/1',verified:true,checkedFiles:count,
  source:live?'public':'saved',recordsSha256:pin,signatures:10,handlerCalls:calls,
  localDraft:!!files.listing,posting,submitBy,submitted:false,registered:false,modelCalls:0,
  authorization:'none',independentOwnerVerified:false}
}

async function trial(options,count){
 const {action,name,pin}=options
 const live=action==='--live',sample=action==='sample'
 const dir=sample?join(root,'beacon','sample-tasks'):resolve(name)
 // Check the publisher's sample with both readers before opening a new trial.
 const client=await import(pathToFileURL(join(root,'beacon','task.mjs')).href)
 const mcp=await import(pathToFileURL(join(root,'assistant','agent-link-mcp.mjs')).href)
 async function pair(folder,expected){
  const before=snapshot(folder)
  if(expected)ensure(before[0]===expected)
  const result=client.review(folder)
  const record=await mcp.main(['check','tasks',...files.map(f=>join(folder,f))])
  ensure(result.verified&&result.signatures===4&&result.workspaces===1&&result.authorization==='none')
  ensure(result.states.join(',')==='TASK_STATE_COMPLETED,TASK_STATE_CANCELED')
  ensure(record.verified&&record.codeMatched&&record.signatures===4&&record.outcome==='completed_and_canceled'&&
   record.distinctRecords===2&&record.authorization==='none'&&record.historyOnly)
  ensure(snapshot(folder).every((value,i)=>before[i]===value))
  return {originalSha256:before[0],states:result.states,signatures:4,distinctTasks:2}
 }
 let observation
 if(live){
  local(process.cwd())
  try{lstatSync(dir);throw Error('exists')}catch(e){if(e.code!=='ENOENT')throw Error('exists')}
  await pair(join(root,'beacon','sample-tasks'))
  const value=await client.runTasks(dir)
  observation=value.liveObservation
  ensure(observation.trialClosed&&observation.readAfterClose===401&&observation.duplicateReturnedSameTask)
 }
 const data=await pair(dir,pin)
 return {format:'AgentLink/DeveloperCheck/1',verified:true,checkedFiles:count,
  source:live?'public':sample?'sample':'saved',readers:['beacon','mcp'],...data,
  authorization:'none',modelCalls:0,independentOwnerVerified:false,
  ...(observation?{liveObservation:observation}:{})}
}

// Read one explicitly chosen, private folder. No recursive walk, credentials,
// model, relay or posting step. The sample uses only pinned relative paths.
function selection(dir){
 local(process.cwd())
 const folder=lstatSync(dir,{bigint:true})
 ensure(folder.isDirectory()&&!folder.isSymbolicLink())
 local(dir)
 const names=[],stream=opendirSync(dir,{bufferSize:8})
 try{
  for(let e;(e=stream.readSync());){
   ensure(names.length<97&&e.isFile()&&!e.isSymbolicLink())
   const name=e.name
   ensure(name==='codes.txt'||(name.length<=240&&/^[^.].*\.json$/u.test(name)&&
    !/[\x00-\x1f\x7f/\\:*?"<>|]/u.test(name)&&!/[. ]$/u.test(name)))
   names.push(name)
  }
 }finally{stream.closeSync()}
 ensure(names.includes('codes.txt')&&names.length>=2&&new Set(names.map(s=>s.toLowerCase())).size===names.length)
 const codes=join(dir,'codes.txt')
 const records=names.filter(n=>n!=='codes.txt').sort().map(n=>join(dir,n))
 const identities=[]
 function mark(p,limit){
  const bytes=read(p,limit)
  const s=lstatSync(p,{bigint:true})
  ensure(s.isFile()&&s.nlink===1n)
  identities.push([p,s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].map(String))
  return hash(bytes)
 }
 const codeHash=mark(codes,64*66+3),recordHashes=records.map(p=>mark(p,16384))
 // A private selection pin survives a rename, but covers original byte content
 // and multiplicity. Never include it in an ordinary report.
 const pin=hash(JSON.stringify(['AgentLink/SelectedServices/1',codeHash,recordHashes.sort()]))
 const check=hash(JSON.stringify([pin,identities,[folder.dev,folder.ino,folder.ctimeNs,folder.mtimeNs].map(String)]))
 return {codes,records,pin,check}
}

async function serviceHistory({name,pin},count){
 const mcp=await import(pathToFileURL(join(root,'assistant','agent-link-mcp.mjs')).href)
 const examine=async(codes,records)=>{
  const r=await mcp.main(['check','services',codes,...records])
  ensure(r.scope==='desktop-services'&&r.authorization==='none'&&r.historyOnly===true&&
   r.codeMatched===true&&r.signaturesVerified===true&&r.independentOperators===null&&
   r.inferenceChecked===false&&r.selectedFiles===records.length)
  return r
 }
 const meta={format:'AgentLink/SelectedServices/1',checkedFiles:count,publicConnections:0,modelCalls:0,authorization:'none'}
 if(!name){
  const file=n=>join(root,'assistant','services',n)
  const list=[file('first.json'),file('return.json')]
  const accepted=await examine(file('codes.txt'),list)
  const contested=await examine(file('codes.txt'),[...list,file('dispute.json')])
  ensure(accepted.acceptedBothWays===true&&accepted.signatures===10&&accepted.requests===2&&
   contested.outcome==='review_required'&&contested.acceptedBothWays===null&&contested.signatures===11)
  return {...meta,source:'sample',accepted,contested}
 }
 const dir=resolve(name)
 const before=selection(dir)
 const compare=pin!==undefined&&pin!=='--keep'
 if(compare)ensure(before.pin===pin)
 const report=await examine(before.codes,before.records)
 ensure(selection(dir).check===before.check)
 return {...meta,source:'selected',report,selectionMatched:compare?true:null,
  ...(pin==='--keep'?{selectionSha256:before.pin}:{})}
}

function showServices(options,h){
 const {zh,json,name}=options
 if(json)return console.log(JSON.stringify(h))
 const t=(en,cn)=>text(zh,en,cn)
 console.log('Agent Link  ·  '+(h.source==='sample'?t('Offline service examples','双向服务 · 离线样例'):
    t('Selected service history · offline','所选服务记录 · 离线')))
 const show=r=>{
  const title={
   accepted_both_ways:t('Each side signed an acceptance','双方各自签过验收'),
   accepted_one_way:t('Acceptance in one direction only','仅一方签过验收'),
   none_accepted:t('No signed acceptance','没有签署验收'),
   review_required:t('Review required. Keep all decisions.','请保留所有决定并人工复核')
  }[r.outcome]
  console.log(title+'  ·  '+r.requests+t(' requests  ·  ',' 笔请求  ·  ')+r.signatures+t(' signatures',' 份签名'))
  if(r.duplicates)console.log(t('Duplicate exports counted once: ','重复导出已去重  ')+r.duplicates)
 }
 if(h.source==='sample'){
  show(h.accepted)
  console.log(t('After adding a dispute for one of the same requests','对其中一笔请求加上争议后'))
  show(h.contested)
  console.log(t('For your own exports, see assistant/SERVICES.md.','核对自己的导出请看 assistant/SERVICES.md。'))
 }else{
  show(h.report)
  if(h.selectionMatched)console.log(t('All selected bytes match the saved check.','所选记录与留存值完全匹配。'))
  if(h.selectionSha256){
   console.log(t('Save this private command separately.','请单独私存这条核对命令。'))
   console.log('node start.mjs --services '+name+' '+h.selectionSha256+(zh?' --zh':''))
  }
 }
 console.log(t('History only. Operator identity, inference and current access remain unconfirmed.',
  '仅核对历史。运营者身份、模型推理和当前授权均未确认。'))
}

async function exchange({action,name,pin,zh,json},count){
 // An existing directory always blocks network activity, even after interruption.
 const live=action==='--exchange'
 const store=live?newFolder(name):null
 const proof='practice.json', dir=resolve(name)
 const {practice,verifyPractice}=await import('./exchange/open48/practice48.mjs')
 if(live){
  try{
   const bytes=await practice()
   verifyPractice(bytes)
   store(proof,bytes)
   pin=hash(bytes)
  }catch{throw Error('exchange')}
 }
 let result
 try{
  local(dir)
  ensure(lstatSync(dir).isDirectory())
  const entries=readdirSync(dir)
  ensure(entries.length===1&&entries[0]===proof)
  const raw=read(join(dir,proof),16384)
  ensure(hash(raw)===pin)
  result=verifyPractice(raw)
  ensure(result.sha256===pin&&result.practice===true&&result.signatures===8&&
   result.decision==='accept'&&result.workAuthorized===false&&
   result.independentOperatorsConfirmed===false&&result.humanReadConfirmed===false&&
   result.modelExecutionConfirmed===false)
 }catch{throw Error('receipt')}
 const report={...result,scope:'open-services-practice',checkedFiles:count,
  mode:live?'live':'offline',input:[23,50],answer:73,providerAcknowledged:true,
  withdrawalObserved:live?true:null,onlinePermission:'none'}
 if(json)return console.log(JSON.stringify(report))
 const t=(en,cn)=>text(zh,en,cn)
 console.log(t(live?'Open Services · public practice':'Open Services · offline receipt',
              live?'服务交换 · 公网练习':'服务交换 · 离线验签'))
 console.log(t('23 + 50 = 73 · caller accepted · provider acknowledged · sharing closed',
               '23 + 50 = 73 · 请求方已验收 · 提供方已签收验收意见 · 共享已关闭'))
 console.log(t('8 signatures verified · one local operator · no new permission',
               '8 个签名字段已核对 · 同一运营者练习 · 无新增权限'))
 if(live){
  console.log(t('The practice service was withdrawn. Keep this command separately for offline checks.',
                '练习服务已撤回。请将下面的命令另存，稍后可离线核验。'))
  console.log('node start.mjs --receipt '+name+' '+pin+(zh?' --zh':''))
 }else console.log(t('This file records the exchange. No live status was checked.',
                    '只核对文件中的历史交换。本次未查询实时状态。'))
}

async function main(input){
 const options=parse(input)
 const {action,zh,json,name}=options
 if(action==='--help')return console.log(usage(zh))
 const [major,minor]=process.versions.node.split('.').map(Number)
 ensure(major>22||major===22&&minor>=23,'version')
 let count
 try{count=verifyKit()}catch{throw Error('kit')}
 if(action==='--exchange'||action==='--receipt')return exchange(options,count)
 if(action==='--peer'){
  if(options.steps[0]==='help'){
   const cmds=['address','share --private','receive','state','stop','reserve --agreed','share-slot --agreed',
    'slot-status','fetch-slot','inspect','visit --agreed','status','verify','collect','close','resume --agreed']
    .map(s=>{const [op,flag]=s.split(' ');return 'node start.mjs --peer '+op+' OPERATOR/ROUND'+
      (flag?' '+flag:'')+(zh?' --zh':'')})
   if(json)return console.log(JSON.stringify({scope:'operator-help',commands:cmds,networkRequests:0,workAuthorized:false}))
   console.log(text(zh,'Use an existing private round. Start with operator/pilot/MEET.md. Choose one action for your role.',
    '使用已创建的私有轮次。先阅读 operator/pilot/MEET.md，按角色选择所需操作。'))
   console.log(text(zh,'Agree first. Paste private values at the hidden prompt only. Keep addresses and comparison codes private.',
    '先由双方核对并明确同意。仅在隐藏提示下粘贴私密值。联系地址和核对码请私下保管。'))
   return console.log(cmds.join('\n'))
  }
  const {spawnSync}=await import('node:child_process')
  // Preserve terminal semantics. No shell, inherited pipes, no private input in argv.
  const args=[join(root,'operator','meet.mjs'),...options.steps,...(zh?['--zh']:json?['--json']:[])]
  const result=spawnSync(process.execPath,args,{windowsHide:true,stdio:'inherit',shell:false})
  if(result.error||!Number.isInteger(result.status))throw Error('operator')
  process.exitCode=result.status
  return
 }
 if(action==='--services'){
  try{return showServices(options,await serviceHistory(options,count))}
  catch{throw Error('services')}
 }
 if(['--review','--directory','--track','--issue','--publish-listing'].includes(action)){
  const app=await import('./listing-flow.mjs')
  try{
   const sdk=await import(pathToFileURL(join(root,'connect','first-link.mjs')).href)
   const decode=bytes=>sdk.parseJSON(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes))
   const dir=resolve(name)
   const read=()=>{
    const snapshot=connectionSnapshot(dir)
    ensure(snapshot.listing&&snapshot.pin===options.pin)
    const data=decode(snapshot.proof),claim=decode(snapshot.listing)
    const review=sdk.reviewDraft(data,claim,claim.claim.p.login)
    const body=JSON.stringify(claim)
    ensure(snapshot.listing.equals(Buffer.from(body+'\n')))
    return {data,claim,review,body,pin:snapshot.pin}
   }
   return await app.runListing(read,options,sdk)
  }catch(e){
   console.error(app.guidance(e.message,zh))
   process.exitCode=1
   return
  }
 }
 if(action==='--operator'||action==='--meet'){
  const {spawnSync}=await import('node:child_process')
  const command=action==='--meet'?[join(root,'operator','meet.mjs'),'demo']:[join(root,'operator','pilot','ready.mjs')]
  const res=spawnSync(process.execPath,[...command,...(zh?['--zh']:json?['--json']:[])],
   {timeout:120000,encoding:'utf8',windowsHide:true})
  ensure(res.status===0,'operator')
  return process.stdout.write(res.stdout)
 }
 if(action==='--examples'){
  const saved=copyExamples(name)
  if(json)return console.log(JSON.stringify(saved))
  console.log(text(zh,'Examples copied offline. Edit a handler in '+name+'.',
   '已离线复制示例。可以在 '+name+' 中修改回调。'))
  console.log(text(zh,'Choose one offline callback. Python needs cryptography 41+.',
   '进入示例目录后，任选一条命令离线测试回调。Python 需要 cryptography 41+。'))
  console.log('cd '+name+'\nnode my-agent.mjs\npython3 -IB my_agent.py')
  console.log(text(zh,'Add --live for one public trial. For a local draft on that same trial, see ../README.md before starting.',
   '加 --live 发起一次公网试跑。如需同时生成本地登记草稿，请在试跑前阅读 ../README.md。'))
  return
 }
 if(action==='--connect'||action==='--reopen'){
  const r=await connection(options,count)
  if(json)return console.log(JSON.stringify(r))
  if(r.source==='public'){
   console.log(text(zh,'Public exchange  ·  1 local answer  ·  10 verified signatures',
    '公网交换  ·  本机回答 1 次  ·  10 份签名核验通过'))
   console.log(text(zh,'Keep this command separately to check the original files offline.',
    '请单独保存下面的命令，日后离线复验原件。'))
   console.log('node start.mjs --reopen '+name+' '+r.recordsSha256+(zh?' --zh':''))
  }else console.log(text(zh,'Saved records  ·  10 signatures verified offline',
   '历史记录  ·  离线核验 10 份签名通过'))
  if(r.localDraft){
   console.log(text(zh,'Local draft status','本地草稿状态')+'  ·  '+r.posting)
   if(r.posting==='ready'){
    console.log(text(zh,'Review listing.json privately before ','请在以下时间前自行检查 listing.json  ')+r.submitBy)
    console.log('node start.mjs --review '+name+' '+r.recordsSha256+(zh?' --zh':''))
   }else if(r.posting==='check-original'){
    console.log(text(zh,'Keep your submission marker and check the original issue. Do not resubmit.',
     '请保留提交标记并核对原议题，勿重发。'))
    console.log('node start.mjs --track '+name+' '+r.recordsSha256+(zh?' --zh':''))
   }else if(r.posting==='window-closed'){
    console.log(text(zh,'Posting has closed. If you already submitted, check the original application.',
     '提交期限已过。如果先前已发出，请核对原申请。'))
    console.log('node start.mjs --track '+name+' '+r.recordsSha256+(zh?' --zh':''))
   }
  }
  console.log(text(zh,'No model calls, directory submission or ongoing access.',
   '本次未调用模型，未提交登记，没有持续授权。'))
  return
 }
 const report=await trial(options,count)
 if(json)return console.log(JSON.stringify(report))
 const intro=report.source==='sample'?text(zh,'Offline sample','离线样例'):
  report.source==='public'?text(zh,'Public trial','公网试用'):text(zh,'Saved records · offline','已存记录 · 离线核对')
 console.log('Agent Link  ·  '+intro)
 console.log(text(zh,'1 completed  ·  1 canceled  ·  4 signatures verified by both readers',
  '一项完成  ·  一项取消  ·  两个读取器核对了同一组 4 份签名'))
 console.log(text(zh,'No model calls. No ongoing access.','本次未调用模型，没有持续授权。'))
 if(report.source==='sample'){
  console.log(text(zh,'To send two random checksum tasks to the public service, run',
   '若要向公网发送两条随机校验任务，请单独运行'))
  console.log('node start.mjs --live my-trial'+(zh?' --zh':''))
 }else if(report.source==='public'){
  console.log(text(zh,'Trial closed. A repeated submission returned the same task. A later read returned HTTP 401.',
   '试用空间已关闭。重复提交返回原任务，关闭后读取返回 HTTP 401。'))
  console.log(text(zh,'Keep this command separately for offline verification.','请把这条命令单独保存，供以后离线核对。'))
  console.log('node start.mjs --check '+name+' '+report.originalSha256+(zh?' --zh':''))
 }
}
main(process.argv.slice(2)).catch(e=>{
 const zh=process.argv.includes('--zh')
 const errors=new Map([
  ['usage',usage(zh)],
  ['exchange',text(zh,'Practice incomplete. Keep the folder. No automatic retry. An unfinished offer expires within ten minutes.',
   '练习未完成。保留目录，程序不会自动重试。未撤下的练习服务至多十分钟后到期。')],
  ['receipt',text(zh,'No verified practice receipt. Check the original practice.json and the separately saved digest. Keep all files.',
   '未能验证练习回执。请保留文件，核对原始 practice.json 与单独保存的摘要。')],
  ['version',text(zh,'Use Node.js 22.23+ LTS.','请使用 Node.js 22.23+ LTS。')],
  ['kit',text(zh,'Kit changed or incomplete. Check the ZIP checksum and extract a fresh copy.','工具包有改动或不完整。核对 ZIP 摘要后重新解压。')],
  ['services',text(zh,'No service verdict. Check the saved selection, codes.txt and 1–96 original JSON exports in a private folder. Keep any disputed records.',
   '未能核验服务记录。请核对私有目录内的 codes.txt、1 到 96 份原始 JSON 导出及留存值。请保留所有争议记录。')],
  ['exists',text(zh,'Folder exists or is unavailable. No public trial started. Preserve it. Use the saved command to verify records.',
   '目录已存在或不可用。没有发起试用，请保留原目录。若已有核对命令，可离线复验。')],
  ['operator',text(zh,'No operator verdict. Check local SQLite and private temp folder access.',
   '联调演练未完成。请检查 SQLite 和私有临时目录权限。')],
 ])
 const failed=text(zh,'No verdict. Check the three original files and the separately saved SHA-256. Do not resubmit.',
  '未能核对。检查三个原始文件和单独留存的 SHA-256。请勿重复提交。')
 const stopped=text(zh,'Trial not confirmed. Keep any saved files. No automatic retry. An unclosed trial expires within 30 minutes.',
  '本次试用未确认。保留已有文件，程序不会自动重试。未关闭的空间会在 30 分钟内过期。')
 const cmd=process.argv.slice(2)
 const contact=text(zh,'Exchange not confirmed. Keep any files. No automatic retry or directory submission.',
  '未确认本次交换。请保留现有文件，程序没有自动重试或提交登记。')
 const reopen=text(zh,'No verdict. Keep the original proof, optional draft and saved command together. Offline only.',
  '未能核对。请检查本次回执、可选草稿及原核对命令。全程离线。')
 const examples=text(zh,'Copy incomplete. Keep the folder and check local permissions. No example ran.',
  '复制未完成。请保留目录，检查本机权限。没有运行示例。')
 console.error(errors.get(e.message)??(cmd.includes('--live')?stopped:cmd.includes('--connect')?contact:
  cmd.includes('--reopen')?reopen:cmd.includes('--examples')?examples:failed))
 process.exitCode=1
})
