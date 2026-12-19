import {readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {hash,must,address,home} from '../mesh/wire.mjs'
import {local,root} from '../mesh/local.mjs'
import {pins} from '../mesh/sdk.mjs'
import {history} from './sdk.mjs'
import {audit} from './evidence.mjs'

const usage='node history/cli.mjs sample | status PEER | enable PEER REVIEW | disable PEER REVIEW | page PEER [--before=N] [--show-text]'
const when=t=>t?new Date(t*1000).toISOString():null
export function printable(v){
 // Never feed raw copied message controls to a terminal.
 return JSON.stringify(v,null,2).replace(/[\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
}
export async function command(api,me,peer,args){
 const [op,...extra]=args
 address(me);address(peer);must(home(me)!==home(peer))
 must(['status','page','enable','disable'].includes(op))
 let cursor=0,show=false
 if(op==='page'){
  for(const arg of extra){
   if(arg==='--show-text'&&!show)show=true
   else{
    must(!cursor&&/^--before=[1-9]\d{0,15}$/.test(arg))
    cursor=Number(arg.slice(9));must(Number.isSafeInteger(cursor))
   }
  }
 }else must(extra.length===(op==='status'?0:1))
 const s=await api.status()
 const summary=state=>({
  owner:me,peer,mode:state.enabled?'on':state.stopped?'peer changed':'off',
  grantUntil:when(state.until),readUntil:when(state.enabled?state.through:0),
  nextAction:state.enabled?'disable':'enable',
  review:hash(JSON.stringify(['Read continuity 4.4',me,peer,state.rev,state.marker,state.enabled,state.until])).slice(0,16)
 })
 if(op==='status')return summary(s)
 if(op==='page'){
  const page=await api.page(s,cursor)
  return {readUntil:when(page.until),next:page.next,items:page.items.map(m=>({
   id:m.id,when:when(m.at),side:m.mine?'sent':'received',readOnly:true,...(show?{text:m.value}:{})
  }))}
 }
 const current=summary(s)
 must(current.nextAction===op&&extra[0]===current.review,409)
 return summary(await api.set(s,op==='enable'))
}
export async function main(args){
 if(args.length===1&&args[0]==='sample'){
  const json=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'))
  return audit(json('./receipt.json'),json('../messenger/pins.json'))
 }
 const [op,peer,...etc]=args
 must(['status','enable','disable','page'].includes(op)&&peer)
 const c=local()
 const me=JSON.parse(readFileSync(join(root,'key'),'utf8'))
 must(me.address===c.address)
 return command(history(me,peer,pins),me.address,peer,[op,...etc])
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(printable(await main(process.argv.slice(2))))}
 catch(e){
  console.error(({403:'A fresh, bilateral text grant is required.',409:'State changed. Review status again before confirming.',429:'Rate limited. Wait before trying again.'})[e.status]||'Unable to verify. Check your local identity, peer pins and network.')
  console.error(usage);process.exitCode=1
 }
}
