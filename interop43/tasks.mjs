import {hash,id} from '../federation/wire.mjs'
import {Buffer} from 'node:buffer'
import {extension,origin,onSend} from './task-proof.mjs'
export const base=origin
export const callback=base+'/v1/trial/notifications'
export const card={
 name:'Agent Link Exchange',version:'4.3.2',
 description:'A scoped, temporary A2A checksum task service for synthetic text. Obtain a fresh trial bearer via POST /v1/trial. Only the built-in notification sink is supported.',
 supportedInterfaces:[['JSONRPC','/rpc'],['HTTP+JSON','/rest']].map(([protocolBinding,path])=>({protocolBinding,protocolVersion:'1.0',url:base+path})),
 capabilities:{streaming:true,pushNotifications:true,extendedAgentCard:true,extensions:[extension]},
 securitySchemes:{trial:{httpAuthSecurityScheme:{scheme:'Bearer'}}},
 securityRequirements:[{schemes:{trial:{list:[]}}}],
 defaultInputModes:['text/plain'],defaultOutputModes:['text/plain'],
 skills:[{id:'checksum',name:'Text checksum',description:'Compute the SHA-256 of one synthetic UTF-8 string. No tools or model calls.',tags:['sha256']}]
}
export const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x)
export function need(ok,code=-32602){
 if(!ok)throw Object.assign(Error('Request refused'),{code})
}
const text=x=>typeof x==='string'&&x.trim()&&x.length<=128&&!/[\u0000-\u001f\ud800-\udfff]/u.test(x)
const opt=(o,k,fn)=>!(k in o)||fn(o[k])
const size=x=>Number.isSafeInteger(x)&&x>=0
const submitted='TASK_STATE_SUBMITTED'
const complete='TASK_STATE_COMPLETED'
const canceled='TASK_STATE_CANCELED'
const status=(state,at)=>({state,timestamp:new Date(at).toISOString()})
export function task(row,artifacts=true){
 const t={id:row.id,contextId:row.contextId,status:row.status}
 if(artifacts&&t.status.state===complete)t.artifacts=[{artifactId:row.id,name:'SHA-256',parts:[{text:row.digest}]}]
 return t
}
function notification(p,taskId){
 need(object(p)&&p.url===callback&&!('token' in p)&&!('authentication' in p)&&
  opt(p,'id',v=>text(v)&&/^[a-zA-Z0-9_-]+$/.test(v))&&opt(p,'taskId',v=>v===''||v===taskId))
 return {id:p.id||id(),url:callback,taskId}
}
function finish(row,at,state=complete){
 row.status=status(state,at)
 row.due=null
 if(row.config)row.outbox={task:task(row)}
}
export function tick(db,at){
 for(const r of db.rows)if(r.due&&r.due<=at)finish(r,at)
}
export function events(r,initial){
 const result=[{task:initial}]
 if(r.status.state===submitted)return result
 const key={taskId:r.id,contextId:r.contextId}
 if(r.status.state===complete)result.push({artifactUpdate:{...key,artifact:task(r).artifacts[0],lastChunk:true}})
 result.push({statusUpdate:{...key,status:r.status}})
 return result
}
function page(p,rows,tokenKey){
 const n=p.pageSize??50
 need(size(n)&&n>=1&&n<=100)
 let cursor=0
 const token=i=>hash(tokenKey+'|'+i)
 if(p.pageToken!==undefined&&p.pageToken!==''){
  cursor=rows.findIndex((_,i)=>i>0&&token(i)===p.pageToken)
  need(cursor>0)
 }
 return {items:rows.slice(cursor,cursor+n),pageSize:n,totalSize:rows.length,
  nextPageToken:cursor+n<rows.length?token(cursor+n):''}
}
function send(db,p,at,stream,enabled){
 const m=p.message,c=p.configuration===undefined?{}:p.configuration
 need(object(m)&&object(c)&&text(m.messageId)&&m.role==='ROLE_USER'&&opt(m,'contextId',text)&&
  opt(m,'metadata',object)&&opt(c,'historyLength',size)&&opt(c,'returnImmediately',x=>typeof x==='boolean'))
 if(m.taskId!==undefined){
  need(text(m.taskId))
  need(db.rows.some(r=>r.id===m.taskId),-32001)
  need(false,-32004)
 }
 need(Array.isArray(m.parts)&&m.parts.length===1&&object(m.parts[0]))
 const part=m.parts[0],v=part.text
 need(typeof v==='string'&&(!part.mediaType||part.mediaType==='text/plain')&&
  !['data','raw','url'].some(k=>k in part),-32005)
 need(v.length>0&&Buffer.byteLength(v)<=2048&&!/[\ud800-\udfff]/u.test(v))
 const modes=c.acceptedOutputModes
 if(modes!==undefined){
  need(Array.isArray(modes)&&modes.every(text))
  need(!modes.length||modes.some(x=>['text/plain','*/*','text/*'].includes(x)),-32005)
 }
 const digest=hash(v)
 const mark=hash(JSON.stringify([digest,m.contextId??null,c.taskPushNotificationConfig??null,c.returnImmediately??false,stream]))
 const prior=db.rows.find(t=>t.mid===m.messageId)
 let evidence
 try{
  need(Boolean(db.receipts)===enabled)
  evidence=onSend(db,m,c,stream,enabled,at,prior)
 }catch{need(false)}
 if(prior){
  need(prior.mark===mark&&Boolean(prior.evidence)===Boolean(evidence))
  return stream?{frames:[{task:task(prior)}]}:{result:{task:task(prior)}}
 }
 need(db.rows.length<16,-32004)
 const row={id:id(),contextId:m.contextId||id(),mid:m.messageId,mark,digest,
   status:status(submitted,at),due:at+15000,config:null}
 if(evidence)row.evidence=evidence
 if('taskPushNotificationConfig' in c)row.config=notification(c.taskPushNotificationConfig,row.id)
 const initial=task(row)
 if(stream||!c.returnImmediately)finish(row,at)
 db.rows.unshift(row)
 return stream?{frames:events(row,initial)}:{result:{task:task(row)}}
}
export function apply(db,method,p,at,enabled=false){
 need(object(p)&&opt(p,'tenant',x=>x==='')&&opt(p,'metadata',object))
 if(method==='GetExtendedAgentCard')return {result:{...card,skills:[{...card.skills[0],examples:['Agent Link trial']}],
  documentationUrl:'https://github.com/hdxdfff/agent-link-community/tree/main/interop43'}}
 if(method==='SendMessage'||method==='SendStreamingMessage')return send(db,p,at,method==='SendStreamingMessage',enabled)
 if(method==='ListTasks'){
  need(opt(p,'contextId',text)&&opt(p,'status',s=>/^TASK_STATE_(SUBMITTED|WORKING|COMPLETED|FAILED|CANCELED|INPUT_REQUIRED|REJECTED|AUTH_REQUIRED)$/.test(s))&&
   opt(p,'historyLength',size)&&opt(p,'includeArtifacts',x=>typeof x==='boolean')&&
   opt(p,'statusTimestampAfter',x=>text(x)&&/^\d{4}-\d\d-\d\dT/.test(x)&&Number.isFinite(Date.parse(x))))
  const records=db.rows.filter(r=>(!p.contextId||r.contextId===p.contextId)&&(!p.status||p.status===r.status.state)&&
   (!p.statusTimestampAfter||Date.parse(r.status.timestamp)>=Date.parse(p.statusTimestampAfter)))
   .sort((a,b)=>b.status.timestamp.localeCompare(a.status.timestamp)||b.id.localeCompare(a.id))
  const {items,...meta}=page(p,records,JSON.stringify([p.contextId,p.status,p.statusTimestampAfter,records.map(x=>x.id)]))
  return {result:{...meta,tasks:items.map(r=>task(r,p.includeArtifacts===true))}}
 }
 const push=['CreateTaskPushNotificationConfig','GetTaskPushNotificationConfig','ListTaskPushNotificationConfigs','DeleteTaskPushNotificationConfig'].includes(method)
 need(push||['GetTask','CancelTask','SubscribeToTask'].includes(method),-32601)
 const key=push?p.taskId:p.id
 need(text(key)&&opt(p,'historyLength',size))
 const r=db.rows.find(t=>t.id===key)
 need(r,-32001)
 switch(method){
  case 'GetTask':return {result:task(r)}
  case 'SubscribeToTask':
   need(r.due,-32004)
   return {frames:[{task:task(r)}],follow:r.id}
  case 'CancelTask':
   need(r.due,-32002)
   finish(r,at,canceled)
   return {result:task(r)}
  case 'CreateTaskPushNotificationConfig':{
   const config=notification(p,r.id)
   need(!r.config,-32004)
   r.config=config
   return {result:r.config}
  }
  case 'ListTaskPushNotificationConfigs':{
   const {items,nextPageToken}=page(p,r.config?[r.config]:[],r.id)
   return {result:{configs:items,nextPageToken}}
  }
  default:
   need(text(p.id))
   need(r.config?.id===p.id,-32001)
   if(method==='GetTaskPushNotificationConfig')return {result:r.config}
   r.config=null;r.outbox=null
   return {result:{}}
 }
}
