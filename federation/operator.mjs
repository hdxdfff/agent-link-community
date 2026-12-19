import {verifyBoth} from './sdk.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {check,hex,id,now,must,verifyProof} from './wire.mjs'
import {config} from './config.mjs'
const read=f=>JSON.parse(readFileSync(f,'utf8'))
const save=(name,data)=>writeFileSync(name,JSON.stringify(data,null,2)+'\n',{mode:0o600,flag:'wx'})
function card(file,expected){
 const c=read(file)
 const p=check(c,expected,'card','node at peer link active until')
 must(Math.abs(p.at-now())<=600,408)
 return p
}
function nameOK(s){
 must(/^[a-z][a-z0-9-]{3,48}[a-z0-9]$/.test(s)&&!['agent-link-37-east','agent-link-37-west','agent-link-37-pair'].includes(s))
}
const [op,name,own,ownPin,remote,pin,url,link,mode]=process.argv.slice(2)
try{
 if(op==='init'||op==='pause'){
  nameOK(name)
  save(name+'.'+op+'.jsonc',config(name))
  if(op==='init')console.log('Proposed public channel',id())
 }else if(op==='pair'){
  nameOK(name)
  const a=card(own,ownPin),b=card(remote,pin)
  must(a.active===0&&new Set([a.key,a.node,b.key,b.node]).size===4)
  must(/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(url))
  must(hex(link)&&['checksum','retry','replay'].includes(mode))
  must(!b.active||b.peer===a.key&&b.link===link)
  const vars={MODE:mode==='checksum'?'checksum':'incident',ORIGIN:url,RELAY:b.key,NODE:b.node,LINK:link,
   UNTIL:now()+86400,AUTO_UNTIL:now()+86400,EXAMPLE:mode,PUBLISH:'yes',PUBLIC:'no'}
  save(name+'.pair.jsonc',config(name,vars))
  save(name+'.pins.json',{a:a.key,from:a.node,b:b.key,to:b.node,link})
  console.log('Review the files before deploying. The signed synthetic proof will be public for this configuration.')
 }else if(op==='both'){
  console.log(verifyBoth(read(name),read(own),read(ownPin)))
 }else if(op==='verify'){
  const {a,from,b,to,link}=read(name)
  const s=read(own)
  const data=JSON.parse(check(s,a,'stats','at data').data)
  const t=data.proof
  const p=verifyProof(t,a,b,to,link)
  must(p.key===from)
  console.log('Verified archived proof',p.id,p.service,t.r.p.output)
 }else console.log('Read README.md for init, pair, pause and verify. No deployment performed.')
}catch(e){
 console.error('Configuration or proof rejected. Check pins, files, link and card age. Existing outputs are never overwritten.')
 process.exitCode=1
}
