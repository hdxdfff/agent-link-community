import {evidence} from './agreement-proof.mjs'
import {readFileSync,writeFileSync,lstatSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {approved,endpoint,plan,review,signPlan,sides} from './agreement.mjs'
import {config} from './config.mjs'
import {check,keypair,must,now} from './wire.mjs'
const [op,...v]=process.argv.slice(2)
function pathOK(path,dir=false){
 const s=lstatSync(path)
 must(dir?s.isDirectory():s.isFile()&&s.size<=65536&&s.nlink===1)
 if(process.platform!=='win32')must(!(s.mode&0o077))
}
const read=f=>{must(lstatSync(f).isFile()&&lstatSync(f).size<=65536);return JSON.parse(readFileSync(f,'utf8'))}
const save=(f,v)=>writeFileSync(f,JSON.stringify(v,null,2)+'\n',{flag:'wx',mode:0o600})
function secret(folder){
 pathOK(folder,true)
 const file=join(folder,'key')
 pathOK(file)
 return read(file)
}
function run(){
 const [a,b,c,d,e]=v
 if(op==='init'&&v.length===4){
  const card=check(read(c),d,'card','node at peer link active until')
  must(card.active===0&&Number.isSafeInteger(card.at)&&Math.abs(now()-card.at)<600)
  const k=keypair(),site={url:b,node:card.node,relay:d,operator:k.key}
  endpoint(site)
  mkdirSync(a,{mode:0o700})
  save(join(a,'key'),k)
  save(join(a,'site.json'),site)
  return site
 }
 if(op==='propose'&&v.length===4){
  const p=plan(read(a),read(b),c)
  const digest=review(p)
  save(d,p)
  return {digest,plan:p}
 }
 if(op==='review'&&v.length===1){
  const p=read(a)
  return {digest:review(p),plan:p,scope:'One public synthetic job each. Incident enables Workers AI.'}
 }
 if(op==='approve'&&v.length===4){
  const k=secret(a),p=read(b)
  must(sides.includes(c))
  const mine=read(join(a,'site.json'))
  endpoint(mine)
  must(Object.keys(mine).every(f=>mine[f]===p[c][f]))
  const sig=signPlan(p,c,d,k)
  save(join(a,p.link+'.approval.json'),sig)
  return {side:c,digest:d}
 }
 if(op==='build'&&v.length===5){
  must(sides.includes(d))
  const p=read(a),bundle={plan:p,left:read(b),right:read(c)}
  must(approved(bundle,e)<=now()&&p.until>now()+60)
  const own=p[d],peer=p[d==='left'?'right':'left']
  const [name,account]=endpoint(own),[other,remote]=endpoint(peer)
  must(!['agent-link-37-east','agent-link-37-west','agent-link-37-pair'].includes(name))
  const same=account===remote
  const vars={CONSENT42:JSON.stringify(bundle),EXPECT42:e,SIDE42:d,
   MODE:p.mode,ORIGIN:peer.url,RELAY:peer.relay,NODE:peer.node,LINK:p.link,UNTIL:p.until,
   AUTO_UNTIL:p.until,EXAMPLE:d==='left'?'retry':'replay',PUBLISH:'yes',PUBLIC:'no',LOCAL_PAIR:same?'yes':'no'}
  const cfg={...config(name,vars,same?other:undefined),main:'consented.mjs'}
  save(name+'.'+p.link+'.jsonc',cfg)
  return {name,link:p.link,until:p.until,sameAccount:same,reviewedIndependent:false}
 }
 if(op==='verify'&&v.length===6){
  return evidence({plan:read(a),left:read(b),right:read(c)},v[5],read(d),read(e))
 }
 throw Error()
}
try{console.log(JSON.stringify(run(),null,2))}catch{
 console.error('Stopped. Check CONSENT.md, file paths, new output names, card freshness, operator pins, digest, signatures and deadlines.')
 process.exitCode=1
}
