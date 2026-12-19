import pins from '../mesh/peers.json'
export default {async fetch(r,e){
 const u=new URL(r.url)
 const fail=status=>Response.json({error:'denied'},{status})
 if(!u.pathname.startsWith('/relay/'))return e.ASSETS.fetch(r)
 const name=u.pathname.slice(7)
 if(r.method!=='POST'||r.headers.get('origin')!==u.origin||!Object.hasOwn(pins,name)||u.search||
  r.headers.get('content-type')!=='application/json'||!/^\d{1,5}$/.test(r.headers.get('content-length')||'')||Number(r.headers.get('content-length'))>11000)return fail(403)
 if(!(await e.LIMIT.limit({key:r.headers.get('CF-Connecting-IP')||'local'})).success)return fail(429)
 const target=pins[name],body=await r.text()
 const response=await e[name.toUpperCase()].fetch(target.url+'/v1/cmd',{method:'POST',headers:{'content-type':'application/json'},body,redirect:'manual'})
 if(response.status>=300&&response.status<400)return fail(502)
 return new Response(response.body,{status:response.status,headers:{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'}})
}}
