import {mkdirSync,existsSync,lstatSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {homedir} from 'node:os'
import {client,identity,pins} from './sdk.mjs'
import {must,home} from './wire.mjs'
export const root=resolve(process.env.AL38_HOME||join(homedir(),'.agent-link38'))
function safe(path,folder){
 const s=lstatSync(path)
 must((folder?s.isDirectory():s.isFile())&&(process.platform==='win32'||!(s.mode&0o077)))
}
export function local(init){
 if(init){
  must(Object.hasOwn(pins,init))
  mkdirSync(root,{recursive:true,mode:0o700})
 }
 safe(root,true)
 const path=join(root,'key')
 if(init&&!existsSync(path)){
  const me=identity(init)
  if(process.env.AL38_PEERS)me.homeKey=pins[init].key
  writeFileSync(path,JSON.stringify(me),{flag:'wx',mode:0o600})
 }
 safe(path,false)
 const me=JSON.parse(readFileSync(path,'utf8'))
 if(me.homeKey||process.env.AL38_PEERS)must(me.homeKey&&me.homeKey===pins[home(me.address)]?.key,403)
 const c=client(me)
 if(init)must(c.address.split(':')[1]===init)
 return c
}
export function persist(name,data){
 const path=join(root,name)
 writeFileSync(path,JSON.stringify(data),{flag:'wx',mode:0o600})
}
