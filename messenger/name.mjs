import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {local,root} from '../mesh/local.mjs'
import {pins} from '../mesh/sdk.mjs'
import {home,must} from '../mesh/wire.mjs'
import {lookup,claim,resolved} from './names.mjs'
const [op,name]=process.argv.slice(2)
try{
 const c=local(),n=home(c.address),url=pins[n].url
 const handle=op==='claim'?name+'@'+new URL(url).hostname:name
 const {alias,node}=lookup(handle,pins)
 const init={redirect:'error',signal:AbortSignal.timeout(18000)}
 let path='/v1/alias?id='+alias
 if(op==='claim'){
  const me=JSON.parse(readFileSync(join(root,'key'),'utf8'))
  must(me.address===c.address&&node===n)
  path='/v1/alias'
  Object.assign(init,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(claim(me,alias))})
 }else{
  must(op==='resolve')
  if(node!==n)path='/v1/lookup?node='+encodeURIComponent(node)+'&id='+alias
 }
 const r=await fetch(url+path,init)
 must(r.ok,r.status)
 const addr=resolved(await r.json(),handle,pins)
 must(op!=='claim'||addr===c.address)
 console.log(addr)
}catch(e){
 console.error('Address verification failed.',e.status||'Check node pins, clock and account.')
 process.exitCode=1
}
