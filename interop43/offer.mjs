import {readFileSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {id,must,now,check,stamp,ref,exact} from '../federation/wire.mjs'
import {endpoint} from '../federation/agreement.mjs'
const audience='github.com/hdxdfff/agent-link-community'
function validate(card,operator,url,at){
 const c=check(card,card.p.key,'card','node at peer link active until')
 endpoint({operator,url,node:c.node,relay:c.key})
 must(new Set([operator,c.node,c.key]).size===3&&Number.isSafeInteger(c.at)&&Math.abs(at-c.at)<=300)
 must(c.active===0&&c.peer===''&&c.link===''&&c.until===0)
 return c
}
export function verifyInterest(o,login,issue,created,time=now()){
 exact(o,'statement card')
 const s=check(o.statement,o.statement.p.key,'operator-interest43','audience login issue url card scope nonce at')
 must(s.audience===audience&&s.login===login&&/^[a-zA-Z0-9-]{1,39}$/.test(login))
 must(s.issue===issue&&Number.isSafeInteger(issue)&&issue>0&&s.scope==='discussion-only')
 must(Number.isSafeInteger(s.at)&&s.at>=created-60&&s.at<=time+30&&s.at>=time-1800)
 must(s.card===ref(o.card)&&/^[a-f0-9]{32}$/.test(s.nonce))
 const c=validate(o.card,s.key,s.url,s.at)
 return {reference:ref(o.statement),operator:s.key,relay:c.key}
}
export function createInterest(site,key,card,login,issue){
 endpoint(site)
 const at=now()
 const c=validate(card,key.key,site.url,at)
 must(site.operator===key.key&&c.key===site.relay&&c.node===site.node)
 const record={card,statement:stamp(key,'operator-interest43',{audience,login,issue,url:site.url,card:ref(card),
  scope:'discussion-only',nonce:id(),at})}
 verifyInterest(record,login,issue,at)
 return record
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [dir,file,login,num]=process.argv.slice(2)
  const key=join(dir,'key')
  for(const p of [dir,key]){
   const stat=lstatSync(p)
   must(p===dir?stat.isDirectory():stat.isFile()&&stat.nlink===1)
   must(process.platform==='win32'||!(stat.mode&0o077))
  }
  const read=p=>{must(lstatSync(p).size<4096);return JSON.parse(readFileSync(p))}
  const record=createInterest(read(join(dir,'site.json')),read(key),read(file),login,Number(num))
  console.log('/agent-link operator\n'+JSON.stringify(record))
 }catch{console.error('Check private directory, signed paused card age, operator key, GitHub login and issue number.');process.exitCode=1}
}
