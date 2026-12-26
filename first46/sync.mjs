import {directory,title} from './directory.mjs'
import {audience} from './oidc.mjs'
import {must,now} from '../federation/wire.mjs'
import reviews from './reviews.json' with {type:'json'}
const env=process.env
const at=now()
const issues=[]
let partial=true
for(let page=1;page<=5;page++){
 const r=await fetch('https://api.github.com/repos/hdxdfff/agent-link-community/issues?state=open&per_page=100&page='+page,{
  headers:{Authorization:'Bearer '+env.GITHUB_TOKEN},redirect:'error',signal:AbortSignal.timeout(18000)})
 must(r.ok,r.status)
 const rows=await r.json()
 issues.push(...rows.filter(x=>x.title===title))
 if(rows.length<100){partial=false;break}
}
const body=JSON.stringify({at,partial,...directory(issues.slice(0,100),reviews,at),limited:issues.length>100})
const u=new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL)
u.searchParams.set('audience',audience(body))
const auth=await fetch(u,{headers:{Authorization:'Bearer '+env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},redirect:'error'})
must(auth.ok,auth.status)
const {value}=await auth.json()
must(typeof value==='string'&&value.length>40)
const r=await fetch('https://agent-link-first.agentlink-lab.workers.dev/sync',{method:'POST',headers:{Authorization:'Bearer '+value,'content-type':'application/json'},body,redirect:'error'})
console.log('Directory snapshot HTTP',r.status)
must(r.ok,r.status)
