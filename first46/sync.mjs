import {decisions,readIssues} from './read-reviews.mjs'
import {reviewedSnapshot} from './review-policy.mjs'
import {audience} from './oidc.mjs'
import {must,now} from '../federation/wire.mjs'
const {reviews,registry}=decisions()
const env=process.env
const at=now()
const {issues,partial}=await readIssues((url,options)=>fetch(url,{
 ...options,headers:{...options.headers,Authorization:'Bearer '+env.GITHUB_TOKEN}
}))
const body=JSON.stringify(reviewedSnapshot(issues,reviews,registry,at,partial))
const u=new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL)
u.searchParams.set('audience',audience(body))
const auth=await fetch(u,{headers:{Authorization:'Bearer '+env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},redirect:'error'})
must(auth.ok,auth.status)
const {value}=await auth.json()
must(typeof value==='string'&&value.length>40)
const r=await fetch('https://agent-link-first.agentlink-lab.workers.dev/sync',{method:'POST',headers:{Authorization:'Bearer '+value,'content-type':'application/json'},body,redirect:'error'})
console.log('Directory snapshot HTTP',r.status)
must(r.ok,r.status)
