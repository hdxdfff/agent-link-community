import {mkdirSync,openSync,writeFileSync,readFileSync,fsyncSync,lstatSync,renameSync,linkSync,unlinkSync,closeSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {must,id,home,raw} from '../mesh/wire.mjs'
import {identity} from '../mesh/agent.mjs'

export function readJson(file,size=32768,privateFile=false){
 const meta=lstatSync(file)
 must(meta.isFile()&&meta.size>0&&meta.size<=size)
 if(privateFile)must(meta.nlink===1&&(process.platform==='win32'||!(meta.mode&0o077)))
 return JSON.parse(readFileSync(file,'utf8'))
}
export function create(folder,name,pins){
 must(Object.hasOwn(pins,name)&&/^[a-z][a-z0-9-]{1,23}$/.test(name)&&!['constructor','prototype'].includes(name))
 const pin=pins[name]
 raw(pin.key)
 mkdirSync(folder,{mode:0o700})
 writeFileSync(join(folder,'.gitignore'),'*\n',{flag:'wx',mode:0o600})
 const me={...identity(name),homeKey:pin.key}
 writeFileSync(join(folder,'local.json'),JSON.stringify({me,pins}),{flag:'wx',mode:0o600})
 return me.address
}
export function openTrial(folder){
 const info=lstatSync(folder)
 must(info.isDirectory()&&(process.platform==='win32'||!(info.mode&0o077)))
 // Lock a separate empty database. OS-level exclusivity ends on exit or process death.
 // The journal itself is checkpointed even while this process is alive.
 const mutex=join(folder,'.lock.sqlite')
 if(existsSync(mutex))must(lstatSync(mutex).isFile()&&lstatSync(mutex).nlink===1)
 const lock=new DatabaseSync(mutex)
 try{
  lock.exec('BEGIN EXCLUSIVE')
  const read=name=>readJson(join(folder,name),65536,true)
  const has=name=>existsSync(join(folder,name))
  const save=(name,value,replace=false)=>{
   const target=join(folder,name),tmp=join(folder,'.tmp-'+id())
   const fd=openSync(tmp,'wx',0o600)
   try{
    try{writeFileSync(fd,JSON.stringify(value,null,2)+'\n');fsyncSync(fd)}
    finally{closeSync(fd)}
    if(replace)renameSync(tmp,target)
    else linkSync(tmp,target)
   }finally{if(existsSync(tmp))unlinkSync(tmp)}
  }
  const {me,pins}=read('local.json')
  must(me.homeKey===pins[home(me.address)]?.key&&me.signing.key===me.address.split(':')[2],403)
  return {me,pins,read,has,save,release:()=>lock.close()}
 }catch(e){lock.close();throw e}
}
