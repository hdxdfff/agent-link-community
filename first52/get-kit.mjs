// Agent Link Developer Kit 1.6.0. Node.js 22.23+ LTS. No dependencies.
// Default invocation is offline. No install, extraction, identity or task creation.
import {constants,closeSync,fstatSync,fsyncSync,linkSync,lstatSync,mkdirSync,openSync,
 readSync,realpathSync,unlinkSync,writeFileSync} from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const archive='AgentLink-Developer-Kit-1.6.0.zip'
const source='https://agent-link-first.agentlink-lab.workers.dev/sdk/'+archive
const size=747273,chunk=98304
const expected='e15f2599bf2ac69f498ace19e81bcedc682975593cc575e95fcb42c472ba7bdb'
const pins=[
 '4c388ef922bd69fbb7956952ddaac58e93b9b514f37bfb2392066f25a80f2da9',
 '6aa55e584af29b458913c93bca0efa4c2ff9a13ddf428306f0862cb48532a9fd',
 'f2bff675b1b01a189b6af3272100150ab11cbbe87fd4d2584155f718c6d8057f',
 '27e4d63f3e0205ccafb11dccff4118bb4128a1a766151d2885d35ff4f23f3e9f',
 '200eac50be6f3ebd46abf7eb3a683858abd4effdb5ce4496e8456656af2d61a4',
 '6e7dda79bd6d8517e66fee6cd6e714534c3f80530731fdb1043a23f255a25812',
 '4c17580b2580384e88f23536cd5cf381e76cdb8016ddd6d4086c0b8a371b43a4',
 'db7edbd6d072c70b423352a8458b2136a0df0307bfde7f3563821e488b99d551'
]
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
function ensure(condition,key='local'){if(!condition)throw Error(key)}
function lookup(file){return lstatSync(file,{throwIfNoEntry:false})}
const canonical=p=>process.platform==='win32'?p.toLowerCase():p
function directory(folder){
 ensure(lstatSync(folder).isDirectory())
 if(process.platform==='win32')ensure(/^[A-Za-z]:\\/.test(folder))
 ensure(canonical(realpathSync.native(folder))===canonical(folder))
}
function original(file,count,pin){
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
  ensure(used===count&&digest(bytes)===pin)
  return bytes
 }finally{closeSync(fd)}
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
async function piece(get,i){
 const start=i*chunk,end=Math.min(start+chunk,size)-1,length=end-start+1
 let reader
 try{
  const response=await get(source,{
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

export async function receive({folder=process.cwd(),download=false,get=fetch,progress=()=>{}}={}){
 ensure(download===true||download===false)
 const root=resolve(folder)
 directory(root)
 const target=join(root,archive),cache=join(root,'.'+archive+'.parts')
 const result=(used,saved)=>({archive,bytes:size,sha256:expected,verified:true,requests:used,partsReused:saved})
 if(original(target,size,expected))return result(0,0)
 ensure(download,'absent')
 if(!lookup(cache))mkdirSync(cache,{mode:0o700})
 directory(cache)
 const paths=pins.map((pin,i)=>join(cache,String(i+1).padStart(2,'0')+'.part'))
 // Refuse mixed or damaged parts before sending any request.
 const parts=pins.map((pin,i)=>original(paths[i],Math.min(size-i*chunk,chunk),pin))
 const saved=parts.filter(Boolean).length
 for(let i=0;i<pins.length;i++){
  if(parts[i])continue
  const next=await piece(get,i)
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
 const t=(en,cn)=>zh?cn:en
 const help=t('node get-kit.mjs --fetch   Download or resume the verified ZIP from Agent Link.\nnode get-kit.mjs --check   Check the local ZIP offline.\nUse an empty local folder. This tool never extracts or runs your download.',
 'node get-kit.mjs --fetch --zh   下载或续传官方 ZIP。\nnode get-kit.mjs --check --zh   离线核对现有 ZIP。\n首次请用本机空目录。本工具只下载和校验，不自动解压或运行。')
 const mode=args.filter(a=>a!=='--zh'&&a!=='--json')
 if(new Set(args).size!==args.length||mode.length>1||!['--help','--fetch','--check',undefined].includes(mode[0])){
  console.error(help)
  process.exitCode=2
  return
 }
 if(!mode.length||mode[0]==='--help'){console.log(help);return}
 try{
  const r=await receive({download:mode[0]==='--fetch',progress:(n,total)=>{
   if(!json)console.error(t('Verified parts','已核对分段'),n+'/'+total)
  }})
  if(json){console.log(JSON.stringify(r));return}
  console.log(t('ZIP verified','完整包校验通过'),r.archive)
  console.log('SHA-256',r.sha256)
  console.log(t('HTTPS requests','本次请求'),r.requests,t('· parts reused','· 已复用'),r.partsReused)
  console.log(t('Extract the ZIP. In the extracted folder, run node start.mjs offline.',
   '解压后进入含 start.mjs 的目录，运行 node start.mjs --zh 离线检查。'))
 }catch(e){
  const key=['range','integrity','absent','network'].includes(e.message)?e.message:'local'
  const messages={
   range:t('Server did not return the requested part. Keep existing parts.','服务端未返回所需分段。已保留现有分段。'),
   integrity:t('The downloaded bytes did not match the release. Do not use them.','下载内容与发行记录不符。请勿使用。'),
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
