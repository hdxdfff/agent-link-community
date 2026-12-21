// Private stations only. Refusals and post-close storage observations have
// separate signatures and claims. Neither command can enqueue a message.
import {address,check,exact,hex,home,must,now,ref,route,stamp} from '../mesh/wire.mjs'
import {admitted} from './access.mjs'

const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
// Each refusal names the station that actually decided. For a destination
// refusal we return its signed proof unchanged over the verified probe hop.
export class DestinationRefused extends Error {
 constructor(record){super('Destination refused this probe');this.record=record}
}

export function initRefusals(relay){
 relay.db('CREATE TABLE IF NOT EXISTS station_refusals(id TEXT PRIMARY KEY,tag TEXT,until INTEGER,receipt TEXT)')
}
function prior(relay,m,packet){
 const row=relay.one('SELECT tag,receipt FROM station_refusals WHERE id=?',m.id)
 if(!row)return null
 must(row.tag===ref(packet),409)
 return JSON.parse(row.receipt)
}
export function saveRefusal(relay,cmd,record){
 const m=cmd.p
 const old=prior(relay,m,cmd)
 if(old)return old
 must(!relay.one('SELECT 1 seen FROM mail WHERE id=?',m.id),409)
 // Only two admitted identities can reserve these bounded entries. Never
 // evict a valid decision to make room for another.
 relay.db("DELETE FROM station_refusals WHERE until<?",now())
 must(relay.one("SELECT count(*) n FROM station_refusals").n<256,429)
 relay.db("INSERT INTO station_refusals VALUES(?,?,?,?)",m.id,ref(cmd),m.at+86400+90,JSON.stringify(record))
 return record
}

export function refuse(relay,cmd,input){
 const acl=relay.env.ACCESS
 const at=now()
 const {m,from,dest}=route(cmd)
 must(m.kind==='send',403)
 const issuer=input?'destination':'home'
 admitted(acl,m.src,m.dst)
 must(digest(acl.network)&&digest(acl.code))
 if(input){
  exact(input,'q msg')
  const h=check(input.q,relay.peer(from).key,'hop','op from to at nonce tag version claim')
  must(h.from===from&&h.to===relay.self&&dest===relay.self&&hex(h.nonce)&&h.tag===ref(cmd),403)
  must(Math.abs(h.at-at)<=90&&m.at<=at+60&&m.at>at-86400&&['probe','put'].includes(h.op),408)
  if(h.op==='put'){
   must(!prior(relay,m,cmd),403)
   return null
  }
  must(h.version===0&&h.claim==='',403)
 }else{
  must(from===relay.self&&Math.abs(m.at-at)<=90,408)
  relay.peer(dest)
 }
 // Replays cannot turn an earlier signed refusal into accepted mail.
 const saved=prior(relay,m,cmd)
 if(saved)return saved
 if(acl.blocked!==true&&!(acl.until<=at))return null
 must(Math.abs(m.at-at)<=90,408)
 // Never convert a previously recorded transmission into a rejection.
 must(!relay.one('SELECT 1 seen FROM mail WHERE id=?',m.id),409)
 const record=stamp(relay.key,'station.refused',{v:1,network:acl.network,at,src:m.src,dst:m.dst,
  target:m.id,tag:ref(cmd),sent:m.at,issuer,reason:acl.blocked?'blocked':'expired'})
 return saveRefusal(relay,cmd,record)
}

export function checkProbe(relay,peer,msg,packet){
 const p=check(packet,relay.peer(peer).key,'station.refused',
               'v network at src dst target tag sent reason issuer')
 const m=msg.p
 must(p.v===1&&p.network===relay.env.ACCESS.network&&p.issuer==='destination',403)
 must(p.src===m.src&&p.dst===m.dst&&p.target===m.id&&p.tag===ref(msg)&&p.sent===m.at,403)
 must(['blocked','expired'].includes(p.reason)&&Math.abs(now()-p.at)<=90&&Math.abs(p.at-m.at)<=90,403)
 throw new DestinationRefused(packet)
}

export function lookup(relay,cmd){
 const {p}=cmd
 const [_,from,key]=address(p.src)
 const at=now()
 check(cmd,key,'station.lookup','src dst id at target tag sent network side')
 const acl=relay.env.ACCESS
 admitted(acl,p.src,p.dst)
 must(from===relay.self&&p.network===acl.network&&digest(p.network)&&home(p.dst)!==from,403)
 must(hex(p.target)&&hex(p.id)&&p.target!==p.id&&digest(p.tag))
 must(Number.isSafeInteger(p.at)&&Math.abs(at-p.at)<=90,408)
 must(Number.isSafeInteger(p.sent)&&at-p.sent>=180&&at-p.sent<=23*3600,410)
 must(p.side==='out'||p.side==='in')
 // Read the signed-in caller's closed contact only. No cross-relay call and
 // no access to the message, delivery state, remote ACL or other contacts.
 const g=relay.one('SELECT rev,mask,until FROM grants WHERE me=? AND peer=?',p.src,p.dst)
 must(g&&g.rev>0&&g.mask===0&&g.until===0,403)
 const [src,dst]=p.side==='out'?[p.src,p.dst]:[p.dst,p.src]
 const seen=relay.one('SELECT tag FROM mail WHERE id=? AND dir=? AND src=? AND dst=?',p.target,p.side,src,dst)
 const result=!seen?'absent':seen.tag===p.tag?'present':'different'
 return stamp(relay.key,'station.storage',{v:1,network:acl.network,at,query:ref(cmd),revision:g.rev,result})
}
