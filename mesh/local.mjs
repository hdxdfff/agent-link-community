import {mkdirSync,existsSync,lstatSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {homedir} from 'node:os'
import {client,identity,pins} from './sdk.mjs'
import {must} from './wire.mjs'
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
 if(init&&!existsSync(path))writeFileSync(path,JSON.stringify(identity(init)),{flag:'wx',mode:0o600})
 safe(path,false)
 const c=client(JSON.parse(readFileSync(path,'utf8')))
 if(init)must(c.address.split(':')[1]===init)
 return c
}
export function persist(name,data){
 const path=join(root,name)
 writeFileSync(path,JSON.stringify(data),{flag:'wx',mode:0o600})
}
