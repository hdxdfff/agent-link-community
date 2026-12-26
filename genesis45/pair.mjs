import {pathToFileURL} from 'node:url'
import {inspectReport} from '../open44/claim.mjs'
import {now,must,ref} from '../federation/wire.mjs'
const api='https://api.github.com/repos/hdxdfff/agent-link-community/issues/'
export function submission(issue,comments,at=now()){
 must(!issue.pull_request&&issue.state==='open'&&!issue.locked&&issue.title==='/agent-link trial'&&issue.user.type==='User')
 must(issue.comments===comments.length&&comments.length<80&&Number.isSafeInteger(issue.user.id))
 const replies=comments.filter(c=>c.user.id===issue.user.id&&c.user.type==='User'&&
  c.user.login===issue.user.login&&c.created_at===c.updated_at&&/^\/agent-link report44\r?\n/.test(c.body))
 const c=replies.at(-1)
 must(c&&c.body.length<15000&&Number.isSafeInteger(c.id)&&c.issue_url===api+issue.number)
 const posted=Math.floor(Date.parse(c.created_at)/1000)
 must(posted<=at+30&&posted>=at-86400)
 const entry=JSON.parse(c.body.slice(c.body.indexOf('\n')+1))
 const result=inspectReport(entry,issue.user.login,issue.number,Math.floor(Date.parse(issue.created_at)/1000),posted)
 const links=['left','right'].map(k=>ref(JSON.parse(entry[k].p.data).proof.receipt))
 return {author:issue.user.id,issue:issue.number,comment:c.id,result,links}
}
export function match(a,b){
 must(a.issue!==b.issue&&a.author!==b.author&&a.comment!==b.comment)
 const x=a.result,y=b.result
 must(x.operator!==y.operator&&x.side!==y.side)
 for(const key of ['forward','reverse','agreement','service','sameNamespace'])must(x[key]===y[key])
 must(a.links.every((r,i)=>r===b.links[i]))
 return {agreement:x.agreement,service:x.service,forward:x.forward,reverse:x.reverse,
  comments:[a.comment,b.comment],sameNamespace:x.sameNamespace,
  disposition:x.sameNamespace?'shared-namespace':'manual-ownership-review',verifiedIndependent:false}
}
async function get(path){
 const r=await fetch(api+path,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{'user-agent':'AgentLink/4.5.1'}})
 must(r.ok,r.status)
 const raw=await r.text()
 must(raw.length<2200000)
 return JSON.parse(raw)
}
async function issue(number){
 const [i,c]=await Promise.all([get(number),get(number+'/comments?per_page=100')])
 must(i.number===Number(number))
 return submission(i,c)
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const ids=process.argv.slice(2)
  must(ids.length===2&&ids[0]!==ids[1]&&ids.every(s=>/^[1-9][0-9]{0,8}$/.test(s)))
  console.log(JSON.stringify(match(...await Promise.all(ids.map(issue))),null,2))
 }catch{console.error('No matched public receipts. Check two fresh open issue threads and GitHub availability.');process.exitCode=1}
}
