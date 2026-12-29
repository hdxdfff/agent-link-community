// Agent Link Developer Kit 1.7.0 and Operator Check 1.8.0. Node.js 22.23+ LTS.
// Default invocation is offline. No install, extraction, identity or task creation.
import {constants,closeSync,fstatSync,fsyncSync,linkSync,lstatSync,mkdirSync,openSync,
 readSync,realpathSync,unlinkSync,writeFileSync} from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const base='https://agent-link-first.agentlink-lab.workers.dev/sdk/',chunk=98304
const developer={
 archive:'AgentLink-Developer-Kit-1.7.0.zip',size:755294,
 expected:'c6abb9d0d920d843be7b8333f5caf463e0c5c9b8725e5aea7d55e2945573d665',
 pins:[
 '32d6c16c83434ae588aae222ec7f9a16c29c1dd09d44a98c4836098a48402e2b',
 'd984d5c12737d225462c2ddcac91a3262d9275eba9db61b81a9a67a8a5e0db50',
 '3a81542e110f4fb370c3a894b27227f868241cbdb5a34722c7c246505d0744d6',
 'c532842e2bb4c40e1ac177834e2147abf841690b60357fb9cc83d01cfed49c13',
 '5cfe16330e769685535f6eae988ae388d73875b6cc07789a5800c9c80de2d3e0',
 '3c4bb764f9abec479cde9200f5551bb0c44799023cb57152d0e37f05ca7d75bc',
 '28b183df387e6ba9f75c55cb351887eb8d68e4c4998157d7fcd94ce2f8884d6d',
 '00a729d811a7050b72f886661783e9e319eabb27afddb6b10f2d3ada02cda3c8'
 ]}
const operator={
 archive:'AgentLink-Operator-Check-1.8.0.zip',size:226194,
 expected:'4ebae91e4d76858c18d2e448c450218c335a1706f7ba8a4680d273ea593850cb',
 pins:[
  '4218b1095db0bb6416a191a9adb9d3b2792cdfc11b9c7512b3ccffcccab52a99',
  '4d11e7b217eedb0ab7827cede7550ccf0aee02042ab3761d1546b64aad18b0e4',
  '8ed90666a8d64a2a0b417d63b5820936a77a525ab725ea33f2bbe652cbeb81fb'
 ]}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
function ensure(condition,key='local'){if(!condition)throw Error(key)}
function lookup(file){return lstatSync(file,{throwIfNoEntry:false})}
const canonical=p=>process.platform==='win32'?p.toLowerCase():p
function directory(folder){
 ensure(lstatSync(folder).isDirectory())
 if(process.platform==='win32')ensure(/^[A-Za-z]:\\/.test(folder))
 ensure(canonical(realpathSync.native(folder))===canonical(folder))
}
function readLocal(file,count){
 const a=lookup(file)
 if(!a)return null
 ensure(a.isFile()&&a.nlink===1&&a.size===count)
 const fd=openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0))
 try{
  const b=fstatSync(fd)
  ensure(b.isFile()&&a.ino===b.ino&&a.dev===b.dev&&b.size===count&&b.nlink===1)
  const data=Buffer.alloc(count+1)
  let used=0
  while(used<data.length){
   const got=readSync(fd,data,used,data.length-used,null)
   if(!got)break
   used+=got
  }
  const bytes=data.subarray(0,used)
  ensure(used===count)
  return bytes
 }finally{closeSync(fd)}
}
function original(file,count,pin){
 const bytes=readLocal(file,count)
 if(bytes)ensure(digest(bytes)===pin)
 return bytes
}
function publish(file,data,pin){
 // Publish with an exclusive link so a crash or another process cannot replace
 // a user's file. Remove only the fresh temporary name created by this call.
 ensure(digest(data)===pin,'integrity')
 const temp=file+'.'+randomUUID()+'.tmp'
 const fd=openSync(temp,'wx',0o600)
 try{
  try{writeFileSync(fd,data);fsyncSync(fd)}finally{closeSync(fd)}
  linkSync(temp,file)
 }finally{unlinkSync(temp)}
 ensure(original(file,data.length,pin))
}
async function piece(get,i,{archive,size,pins}){
 const start=i*chunk,end=Math.min(start+chunk,size)-1,length=end-start+1
 let reader
 try{
  const response=await get(base+archive,{
   method:'GET',headers:{Range:'bytes='+start+'-'+end,'Accept-Encoding':'identity'},
   redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(45000)
  })
  reader=response.body?.getReader()
  ensure(reader&&response.status===206&&!response.redirected,'range')
  const h=response.headers
  ensure(h.get('content-range')==='bytes '+start+'-'+end+'/'+size&&
   (!h.has('content-length')||h.get('content-length')===String(length))&&
   (!h.has('content-encoding')||h.get('content-encoding')==='identity')&&
   h.get('content-type')?.split(';')[0].trim()==='application/zip','range')
  const data=Buffer.alloc(length)
  let used=0
  for(;;){
   const {done,value}=await reader.read()
   if(done)break
   ensure(used+value.length<=length,'range')
   data.set(value,used)
   used+=value.length
  }
  ensure(used===length,'network')
  ensure(digest(data)===pins[i],'integrity')
  return data
 }catch(e){
  if(reader)try{await reader.cancel()}catch{}
  throw Error(['range','integrity'].includes(e.message)?e.message:'network')
 }finally{reader?.releaseLock()}
}

// Import only whole release-pinned chunks from a separate local copy. A browser's
// file name, extension and claimed byte offsets are never evidence of integrity.
function completePrefix(path,{size,pins}){
 const n=lookup(path)?.size
 ensure(Number.isSafeInteger(n)&&n>=chunk&&n<=size,'prefix')
 const bytes=readLocal(path,n)
 ensure(bytes,'prefix')
 const count=n===size?pins.length:Math.floor(n/chunk)
 const parts=pins.slice(0,count).map((pin,i)=>{
  const data=bytes.subarray(i*chunk,(i+1)*chunk)
  ensure(digest(data)===pin,'integrity')
  return data
 })
 return {parts,ignored:n-parts.reduce((sum,b)=>sum+b.length,0)}
}

export async function receive({folder=process.cwd(),download=false,get=fetch,progress=()=>{},
 kit='developer',importPartial=false}={}){
 ensure(typeof download==='boolean'&&typeof importPartial==='boolean'&&!(download&&importPartial))
 ensure(kit==='operator'||kit==='developer')
 const release=kit==='operator'?operator:developer
 const {archive,size,pins,expected}=release
 const root=resolve(folder)
 directory(root)
 const target=join(root,archive),cache=join(root,'.'+archive+'.parts')
 const result=(used,saved)=>({archive,bytes:size,sha256:expected,verified:true,requests:used,partsReused:saved})
 if(original(target,size,expected))return result(0,0)
 ensure(download||importPartial,'absent')
 const prefix=importPartial?completePrefix(target+'.partial',release):null
 if(!lookup(cache))mkdirSync(cache,{mode:0o700})
 directory(cache)
 const paths=pins.map((pin,i)=>join(cache,String(i+1).padStart(2,'0')+'.part'))
 // Refuse mixed or damaged parts before sending any request.
 const parts=pins.map((pin,i)=>original(paths[i],Math.min(size-i*chunk,chunk),pin))
 const saved=parts.filter(Boolean).length
 if(prefix){
  let imported=0
  for(const [i,bytes] of prefix.parts.entries()){
   if(parts[i])continue
   directory(cache)
   publish(paths[i],bytes,pins[i])
   imported++
  }
  return {archive,verified:false,requests:0,partsImported:imported,partsReady:saved+imported,
   totalParts:pins.length,ignoredBytes:prefix.ignored}
 }
 for(let i=0;i<pins.length;i++){
  if(parts[i])continue
  const next=await piece(get,i,release)
  directory(cache)
  publish(paths[i],next,pins[i])
  parts[i]=next
  progress(parts.filter(Boolean).length,pins.length)
 }
 const bytes=Buffer.concat(parts)
 ensure(bytes.length===size&&digest(bytes)===expected,'integrity')
 directory(root)
 publish(target,bytes,expected)
 return result(pins.length-saved,saved)
}

async function main(args){
 const zh=args.includes('--zh'),json=args.includes('--json')
 const kit=args.includes('--operator')?'operator':'developer'
 const file=(kit==='operator'?operator:developer).archive
 const command='node get-kit.mjs --fetch'+(kit==='operator'?' --operator':'')+(zh?' --zh':'')
 const t=(en,cn)=>zh?cn:en
 const help=[file,command+t('   Download or resume','   下载或续传'),
  t('--operator   Choose Operator Check. Default is Developer Kit.','--operator   选择运营者包，默认是开发者包。'),
  t('--check   Verify an existing ZIP offline.','--check   离线核对现有 ZIP。'),
  t('--import-partial   Offline, verify whole parts from ','--import-partial   离线核对并保存完整分段，来源为 ')+file+'.partial',
  t('Use an empty local folder. Nothing is extracted or run.','首次请用本机空目录。不会自动解压或运行。')].join('\n')
 const mode=args.filter(a=>!['--zh','--json','--operator'].includes(a))
 if(new Set(args).size!==args.length||mode.length>1||!['--help','--fetch','--check','--import-partial',undefined].includes(mode[0])){
  console.error(help)
  process.exitCode=2
  return
 }
 if(!mode.length||mode[0]==='--help'){console.log(help);return}
 try{
  const r=await receive({kit,download:mode[0]==='--fetch',importPartial:mode[0]==='--import-partial',progress:(n,total)=>{
   if(!json)console.error(t('Verified parts','已核对分段'),n+'/'+total)
  }})
  if(json){console.log(JSON.stringify(r));return}
  if(!r.verified){
   console.log(t('Verified parts','已核对分段'),r.partsReady+'/'+r.totalParts,t('· ignored bytes','· 未使用字节'),r.ignoredBytes)
   console.log(t('ZIP pending. Continue with','完整包待核对。接下来运行'),command)
   return
  }
  console.log(t('ZIP verified','完整包校验通过'),r.archive)
  console.log('SHA-256',r.sha256)
  console.log(t('HTTPS requests','本次请求'),r.requests,t('· parts reused','· 已复用'),r.partsReused)
  if(kit==='operator')console.log(t('Extract into a new folder. Run node meet.mjs demo offline.',
    '解压到新目录，进入含 meet.mjs 的目录，运行 node meet.mjs demo 离线预演。'))
  else console.log(t('Extract the ZIP. In the extracted folder, run node start.mjs offline.',
   '解压后进入含 start.mjs 的目录，运行 node start.mjs --zh 离线检查。'))
 }catch(e){
  const key=['range','integrity','absent','network','prefix'].includes(e.message)?e.message:'local'
  const messages={
   prefix:t('Need a local partial copy of at least 96 KiB named ','需要至少 96 KiB 的本地副本，文件名为 ')+file+'.partial',
   range:t('Server did not return the requested part. Keep existing parts.','服务端未返回所需分段。已保留现有分段。'),
   integrity:t('The bytes did not match the release. Keep the original and use a fresh folder.','文件内容与发行记录不符。请保留原件，换新目录重试。'),
   absent:t('ZIP not found. Use --fetch to download.','找不到完整 ZIP。使用 --fetch 下载。'),
   network:t('Download stopped. Run the same command to resume.','下载中断。重新运行同一命令可续传。'),
   local:t('No overwrite. Check local files, permissions and hard link support, or try a new folder.',
    '请检查现有文件、目录权限与硬链接支持，或使用新的空目录。不会覆盖已有文件。')
  }
  console.error(json?JSON.stringify({verified:false,reason:key}):messages[key])
  process.exitCode=1
 }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main(process.argv.slice(2))
