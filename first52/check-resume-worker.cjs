'use strict'
const {buildSync}=require('esbuild')
const {spawn}=require('node:child_process')
const {tmpdir}=require('node:os')
const {Miniflare,Response:Reply,convertV4MiniflareOptions}=require('miniflare')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const hash=b=>require('node:crypto').createHash('sha256').update(b).digest('hex')
const project=path.join(__dirname,'../first46')
const config=JSON.parse(fs.readFileSync(path.join(project,'wrangler.jsonc'),'utf8'))
const sdk=path.join(project,'public/sdk')
const files=fs.readdirSync(sdk).filter(name=>name.endsWith('.zip'))
const script=buildSync({entryPoints:[path.join(project,'worker.mjs')],platform:'node',bundle:true,target:'es2022',format:'esm',write:false}).outputFiles[0].text
let hits=0, unexpected=0
async function asset(r){
 const p=new URL(r.url).pathname
 assert(p.startsWith('/sdk/'))
 const name=p.slice(5)
 assert(files.includes(name))
 assert.equal(r.headers.get('range'),null)
 assert.equal(r.headers.get('if-range'),null)
 hits++
 const data=fs.readFileSync(path.join(sdk,name))
 return new Reply(r.method==='HEAD'?null:data,{headers:{'etag':'"'+hash(data).slice(0,32)+'"','content-type':'application/zip','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-disposition':'attachment; filename="'+name+'"'}})
}
async function interruption(url){
 // Exercise the shipping download code in separate processes. In this fixture
 // only, send the exact SDK request to the loopback Worker, never the Internet.
 const helper=path.join(__dirname,'get-kit.mjs')
 const body=`import {receive} from './get-kit.mjs'
const origin='https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Developer-Kit-1.7.0.zip'
const get=(u,init)=>{
 if(u!==origin)throw Error()
 const target=new URL(new URL(u).pathname, process.argv[2])
 if(target.hostname!=='127.0.0.1')throw Error()
 return fetch(target,init)
}
const progress=n=>{if(process.argv[3]==='stop'&&n===3)process.exit(20)}
const result=await receive({download:true,get,progress})
console.log(JSON.stringify(result))`
 const work=fs.mkdtempSync(path.join(tmpdir(),'kit-resume-'))
 const name='AgentLink-Developer-Kit-1.7.0.zip'
 const file=path.join(work,name)
 const child=mode=>new Promise((resolve,reject)=>{
  const p=spawn(process.execPath,['client.mjs',url.href,mode],{cwd:work,stdio:['ignore','pipe','inherit'],timeout:30000})
  let stdout=''
  p.stdout.on('data',b=>{stdout+=b})
  p.on('error',reject)
  p.on('close',code=>resolve({code,stdout}))
 })
 try{
  fs.copyFileSync(helper,path.join(work,'get-kit.mjs'))
  fs.writeFileSync(path.join(work,'client.mjs'),body)
  assert.equal((await child('stop')).code,20)
  assert.equal(fs.existsSync(file),false)
  assert.equal(fs.readdirSync(path.join(work,'.'+name+'.parts')).length,3)
  for(const count of [5,0]){
   const r=await child('resume')
   assert.equal(r.code,0)
   const summary=JSON.parse(r.stdout)
   assert.equal(summary.requests,count)
   assert.equal(summary.partsReused,count?3:0)
   assert.equal(hash(fs.readFileSync(file)),summary.sha256)
   assert.equal(fs.readFileSync(file).equals(fs.readFileSync(path.join(sdk,name))),true)
  }
 }finally{fs.rmSync(work,{recursive:true,force:true})}
}

async function main(){
 const mf=new Miniflare(convertV4MiniflareOptions({
  script,modules:true,compatibilityDate:config.compatibility_date,
  compatibilityFlags:config.compatibility_flags,host:'127.0.0.1',port:0,logRequests:false,cf:false,
  durableObjects:{STORE:{className:'History',useSQLite:true}},serviceBindings:{ASSETS:asset},
  outboundService:async()=>{unexpected++;return new Reply(null,{status:403})}
 }))
 try{
  const url=await mf.ready
  assert.equal(url.hostname,'127.0.0.1')

  for(const file of files){
   const u=new URL('/sdk/'+file,url),data=fs.readFileSync(path.join(sdk,file))
   const head=await fetch(u,{method:'HEAD'})
   assert.equal(head.status,200);assert.equal(head.headers.get('accept-ranges'),'bytes')
   const e=head.headers.get('etag'),pieces=[]
   for(const [a,b] of [[0,40],[41,data.length-55],[data.length-54,data.length-1]]){
    const r=await fetch(u,{headers:{range:'bytes='+a+'-'+b,'if-range':e}})
    assert.equal(r.status,206)
    assert.equal(r.headers.get('content-type'),'application/zip')
    assert.equal(r.headers.get('content-length'),String(b-a+1))
    assert.equal(r.headers.get('content-range'),'bytes '+a+'-'+b+'/'+data.length)
    assert.equal(r.headers.get('etag'),e)
    pieces.push(Buffer.from(await r.arrayBuffer()))
   }
   assert.deepEqual(Buffer.concat(pieces),data)
   const bad=await fetch(u,{headers:{range:'bytes='+data.length+'-'}})
   assert.equal(bad.status,416);assert.equal(bad.headers.get('content-range'),'bytes */'+data.length)
   assert.equal((await bad.arrayBuffer()).byteLength,0)
   const old=await fetch(u,{headers:{range:'bytes=5-','if-range':'"not-current"'}})
   assert.equal(old.status,200);assert.deepEqual(Buffer.from(await old.arrayBuffer()),data)
  }
  assert.equal(unexpected,0);assert.equal(hits,files.length*6)
  await interruption(url)
  assert.equal(unexpected,0)
  assert.equal(hits,files.length*6+8)
  console.log('isolated ZIPs',files.length,'requests',hits,'outbound',unexpected)
 }finally{await mf.dispose()}
}
main().catch(e=>{console.error(e.name,String(e.message).slice(0,110));process.exitCode=1})
