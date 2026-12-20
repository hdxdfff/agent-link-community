// Validated receipt state is deliberately ephemeral. Returning to an old tab cannot
// replace a newer proof, change a recipient or convert a read into a cancellation.
const stopped=new Set(['expired','revoked','read','failed','cancelled'])
export function advance(prior,next){
 if(!prior)return true
 if(['id','tag','sender','recipient','expires'].some(k=>prior[k]!==next[k]))return false
 if(prior.checkedAt>next.checkedAt||prior.attempts>next.attempts)return false
 if(stopped.has(prior.state))return prior.state===next.state&&prior.code===next.code
 if(prior.state==='delivered'&&next.state==='queued')return false
 return true
}
export function cancellable(v,at){
 return Number.isSafeInteger(at)&&v?.expires>at&&['queued','delivered'].includes(v.state)&&v.clientRead===false
}
export async function confirmCancellation({refresh,valid,grant,send,clock}){
 // Validate the currently displayed entry again after each async boundary. The
 // originating relay finally serializes against concurrent reads and expiry.
 const before=await refresh()
 if(!valid()||!cancellable(before,clock()))return {outcome:'changed',value:before}
 await grant()
 if(!valid()||!cancellable(before,clock()))return {outcome:'changed',value:before}
 let acknowledged=false
 try{
  const result=await send(before.id)
  acknowledged=result?.id===before.id&&result.tag===before.tag&&result.state==='cancelled'
 }catch{
  // Never repeat a cancellation after a timeout. Re-read the signed state.
 }
 if(!valid())return {outcome:'closed'}
 const after=await refresh()
 if(!valid())return {outcome:'closed'}
 if(!advance(before,after))throw Error('Refresh required')
 if(after.state==='cancelled')return {outcome:'cancelled',value:after,acknowledged}
 if(acknowledged||cancellable(after,clock()))throw Error('Refresh required')
 return {outcome:'changed',value:after}
}
