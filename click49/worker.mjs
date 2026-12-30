export default {
 async fetch(request,env) {
  if(!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405})
  const path=new URL(request.url).pathname
  if(path==='/v1/directory')return env.MARKET.fetch('https://agent-link-open.agentlink-lab.workers.dev/v1/directory')
  if(!['/','/style.css','/art.js','/network.js','/events.js','/social.js','/instant.js','/contact-access.js','/conversation.js','/draft.js','/thread.js','/room.css','/network.css','/app.js','/index.html','/receipts.js','/receipts.css'].includes(path))return new Response(null,{status:404})
  const res=await env.ASSETS.fetch(request),h=new Headers(res.headers)
  h.set('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'")
  h.set('Referrer-Policy','no-referrer')
  h.set('X-Content-Type-Options','nosniff')
  h.set('Cache-Control','no-cache')
  return new Response(res.body,{status:res.status,headers:h})
 }
}
