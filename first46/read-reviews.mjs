// No credentials, redirects, writes, or caller-selected network destinations.
import {readFileSync,lstatSync} from 'node:fs'
import {must,now} from '../federation/wire.mjs'
import {title,readClaim} from './directory.mjs'
import {receiptURL} from './directory-receipt.mjs'
import {reviewedSnapshot,compareReviews} from './review-policy.mjs'

const api='https://api.github.com/repos/hdxdfff/agent-link-community/issues?state=open&per_page=100&page='

export function decisions(){
 const file=name=>{
  const path=new URL(name,import.meta.url)
  const s=lstatSync(path)
  must(s.isFile()&&s.size>0&&s.size<=262144)
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(readFileSync(path))
 }
 return {reviews:file('reviews.json'),registry:readClaim(file('project-trials.json'))}
}

async function get(fetcher,url,limit){
 const r=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',
  signal:AbortSignal.timeout(15000),headers:{Accept:'application/json','User-Agent':'AgentLink-Directory-Review'}})
 must(r.status===200&&r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json')
 must(Number(r.headers.get('content-length')??0)<=limit)
 const chunks=[]
 let size=0
 for await(const b of r.body){size+=b.length;must(size<=limit);chunks.push(b)}
 const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(chunks))
 return {text,more:/\brel="next"/i.test(r.headers.get('link')||'')}
}

// The scheduled publisher also uses this pagination and completeness check.
// The reader sets no authorization header. Publishers supply their own reader.
export async function readIssues(fetcher){
 const issues=[],seen=new Set()
 let partial=true
 for(let page=1;page<=5;page++){
  const {text,more}=await get(fetcher,api+page,2*1024*1024)
  const records=JSON.parse(text)
  must(Array.isArray(records)&&records.length<=100)
  for(const r of records){
   must(r?.repository_url==='https://api.github.com/repos/hdxdfff/agent-link-community'&&
    typeof r.title==='string'&&r.state==='open'&&Number.isSafeInteger(r.number)&&r.number>0)
   if(seen.has(r.number))return {issues,partial:true}
   seen.add(r.number)
   if(r.title===title)issues.push(r)
  }
  if(records.length<100){partial=more;break}
 }
 return {issues,partial}
}

export async function readReviews(fetcher=fetch){
 must(process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0')
 const {reviews,registry}=decisions()
 const {issues,partial}=await readIssues(fetcher)
 const packet=readClaim((await get(fetcher,receiptURL,32768)).text)
 const at=now()
 return compareReviews(reviewedSnapshot(issues,reviews,registry,at,partial),packet,at)
}
