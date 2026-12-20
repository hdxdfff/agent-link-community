import {need,now} from './wire.mjs'
// Each response has passed the pinned site's signature and request binding
// in endpoint(). Only a brand-new link may create its initial grant.
export async function pollLink(call,state,peer,service){
 const page=(await call('poll',{peer})).data
 need(page.peer===peer&&Number.isSafeInteger(page.revision)&&page.revision>=0&&Number.isSafeInteger(page.expires),403)
 for(const k of ['inbox','results'])need(Array.isArray(page[k])&&page[k].length<=12)
 need(page.inbox.every(x=>x.request.p.node===peer)&&page.results.every(x=>x.request.p.peer===peer),403)
 if(!page.revision){
  need(!state.peer&&!state.revision&&!state.expires&&!page.inbox.length&&!page.results.length&&page.expires===0&&page.scope==='none',403)
  const grant=(await call('allow',{peer,revision:0,expires:now()+7*86400,quota:32,service})).data
  need(grant.revision===1&&grant.expires>now(),403)
  state.expires=grant.expires
  state.revision=grant.revision
 }else{
  need(page.expires>now()&&page.scope===service,403)
  need(!state.peer||state.peer===peer&&state.scope===service&&state.expires===page.expires,403)
  need(!state.revision||state.revision===page.revision,403)
  state.expires=page.expires
  state.revision=page.revision
 }
 state.peer=peer;state.scope=service
 return page
}
