// This standalone browser has its own origin. It cannot serve any file on
// Link, on a third-party home, or out of the operator's project directory.
import pins from '../pins.json' with {type:'json'}

const origin=pins.summit.url
const files=new Map([
 ['/join','join.html'],['/summit/summit.css','summit.css'],['/summit/nacl.js','nacl.js'],
 ['/summit/license.txt','license.txt'],['/summit/pair.css','pair.css'],
 ...['app','vault','mail','policy','signal','strings','protocol','card','card-store',
     'introductions','intro-wire','intro-transport','pending','proof','state',
     'read-journal','receiving','received','pins','folio','pair-check','pair-client','pair-art','pair-page'].map(f=>['/summit/'+f+'.mjs',f+'.mjs'])
])
const csp="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; "+
 "connect-src 'self' wss://"+new URL(origin).host+"; base-uri 'none'; frame-ancestors 'none'; "+
 "form-action 'none'; object-src 'none'; worker-src 'none'; manifest-src 'none'"
const headers=Object.freeze({
 'content-security-policy':csp,
 'referrer-policy':'no-referrer',
 'cache-control':'no-store',
 'permissions-policy':'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
 'x-content-type-options':'nosniff',
 'cross-origin-resource-policy':'same-origin',
 'cross-origin-opener-policy':'same-origin',
 'x-frame-options':'DENY'
})
const refuse=status=>new Response(null,{status,headers})

export async function summitPage(request,env){
 const u=new URL(request.url)
 if(env.SELF!=='summit'||!env.SUMMIT_WEB||u.origin!==origin||u.href!==origin+u.pathname||
    !files.has(u.pathname))return refuse(404)
 if(!['GET','HEAD'].includes(request.method))return refuse(405)
 const file=files.get(u.pathname)
 const type=file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':
  file.endsWith('.txt')?'text/plain':'text/javascript'
 // No request headers, credentials, query strings or referrers reach the asset binding.
 let res
 try{
  res=await env.SUMMIT_WEB.fetch(new Request(origin+'/'+file,{method:request.method,redirect:'manual'}))
 }catch{return refuse(503)}
 if(res.status!==200||res.redirected)return refuse(503)
 return new Response(request.method==='HEAD'?null:res.body,{
  headers:{...headers,'content-type':type+'; charset=utf-8'}
 })
}
