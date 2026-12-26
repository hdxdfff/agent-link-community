import {need,object} from './tasks.mjs'
const routes=[
 ['POST',/^\/message:send$/,'SendMessage'],
 ['POST',/^\/message:stream$/,'SendStreamingMessage'],
 ['GET',/^\/extendedAgentCard$/,'GetExtendedAgentCard'],
 ['GET',/^\/tasks$/,'ListTasks'],
 ['GET',/^\/tasks\/([a-f0-9]+)$/,'GetTask'],
 ['POST',/^\/tasks\/([a-f0-9]+):cancel$/,'CancelTask'],
 ['POST',/^\/tasks\/([a-f0-9]+):subscribe$/,'SubscribeToTask'],
 ['GET',/^\/tasks\/([a-f0-9]+)\/pushNotificationConfigs$/,'ListTaskPushNotificationConfigs'],
 ['POST',/^\/tasks\/([a-f0-9]+)\/pushNotificationConfigs$/,'CreateTaskPushNotificationConfig'],
 ['GET',/^\/tasks\/([a-f0-9]+)\/pushNotificationConfigs\/([a-zA-Z0-9_-]+)$/,'GetTaskPushNotificationConfig'],
 ['DELETE',/^\/tasks\/([a-f0-9]+)\/pushNotificationConfigs\/([a-zA-Z0-9_-]+)$/,'DeleteTaskPushNotificationConfig']
]
export function rest(path,verb,query,body){
 need(object(body))
 for(const [v,pattern,method] of routes){
  const match=pattern.exec(path)
  if(v!==verb||!match)continue
  const params={...body}
  const add=(key,value)=>{need(!Object.hasOwn(params,key)||params[key]===value);params[key]=value}
  if(match[1])add(method.includes('Push')?'taskId':'id',match[1])
  if(match[2])add('id',match[2])
  const seen=new Set()
  for(const [k,value] of query){
   if(k.toLowerCase()==='a2a-version')continue
   need(['includeArtifacts','statusTimestampAfter','status','contextId','pageSize','pageToken','historyLength'].includes(k)&&!seen.has(k))
   seen.add(k)
   if(['historyLength','pageSize'].includes(k)){need(/^\d+$/.test(value));add(k,Number(value))}
   else if(k==='includeArtifacts'){need(['true','false'].includes(value));add(k,value==='true')}
   else add(k,value)
  }
  return {method,params}
 }
 need(false,-32601)
}
