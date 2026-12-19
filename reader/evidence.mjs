// Offline, pinned verification of a past exchange. Public samples use test identities only.
import {readFileSync,statSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {code,must,shape} from './schema.mjs'
import {proof,proposal,decision,issued,checkedPage,signed,ref,principal} from './validation.mjs'

export async function audit(capture,pins){
 shape(capture,'invitation created grant accepted view response stop closed')
 const {invitation,created,grant,accepted,view,response,stop,closed}=capture
 const g=grant.p,home=principal(g.src,pins),node=home.node,device=invitation.p.key
 const offer=await proposal(invitation,home.h,code(g.offer),created.p.at)
 const enrolled=await proof(created,node,invitation,created.p.at)
 shape(enrolled,'offer until')
 must(enrolled.offer===offer&&enrolled.until===invitation.p.until)
 const {p,a,b}=await decision(grant,invitation,pins,accepted.p.at)
 must(p.offer===offer&&accepted.p.at>=created.p.at&&accepted.p.at<enrolled.until)
 const start=await proof(accepted,node,grant,accepted.p.at)
 const binding=await issued(start,grant,pins,accepted.p.at)
 const cmd=await signed(view,device,'reader.view')
 must(cmd.offer===offer&&cmd.grant===binding&&cmd.home===home.h)
 const page=await proof(response,node,view,response.p.at)
 const items=await checkedPage(page,view,grant,pins,response.p.at)
 must(response.p.at>=accepted.p.at&&response.p.at<g.until)
 must(start.probe.activation.sig===page.probe.activation.sig&&await ref(start.probe.activation)===await ref(page.probe.activation))
 const owner=stop.p.kind==='reader.close'
 const end=await signed(stop,owner?a.k:device,owner?'reader.close':'reader.stop')
 must(end.offer===offer&&closed.p.at>=response.p.at)
 if(owner)must(end.src===g.src&&end.dst===g.dst&&end.grant===binding)
 else must(end.home===a.h)
 const result=await proof(closed,node,stop,closed.p.at)
 shape(result,'offer closed')
 must(result.offer===offer&&result.closed===1)
 const commands=[invitation,grant,view,stop,start.probe.activation,start.probe.q,page.probe.q]
 must(new Set(commands.map(x=>x.p.id)).size===commands.length)
 return {verifiedSignatures:13+items.length*2,selected:items.length,home:a.h,peer:b.h,
  approved:accepted.p.at,released:response.p.at,expires:g.until,closed:closed.p.at,
  stoppedBy:owner?'owner':'screen',directions:items.map(x=>x.mine?'sent':'received'),
  evidence:'signed-release-and-close',independentOperatorConfirmed:false}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const read=(file,max)=>{must(statSync(file).size<=max);return JSON.parse(readFileSync(file,'utf8'))}
  const argv=process.argv.slice(2)
  const sample=argv[0]==='sample'
  must((sample&&argv.length===1)||(!sample&&argv.length>=1&&argv.length<=2))
  const capture=read(sample?new URL('./receipt.json',import.meta.url):argv[0],250000)
  const pins=read(argv[1]||new URL('../messenger/pins.json',import.meta.url),20000)
  console.log(JSON.stringify(await audit(capture,pins),null,2))
 }catch{console.error('Receipt rejected. Use node reader/evidence.mjs sample or FILE [TRUSTED_PINS].');process.exitCode=1}
}
