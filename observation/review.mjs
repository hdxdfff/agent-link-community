import {DatabaseSync} from 'node:sqlite'
import {lstatSync,existsSync,closeSync,openSync} from 'node:fs'
import {must,now} from '../mesh/wire.mjs'
import {reportBytes,live,signObservation} from './protocol.mjs'

// Keep the payload local. Commit the original entry before observing any match count.
export function observe(file,p,bytes,receiver,clock=now){
 const body=reportBytes(p,bytes)
 must(receiver.address===p.destination,403)
 if(existsSync(file)){
  const s=lstatSync(file)
  must(s.isFile()&&s.nlink===1&&(process.platform==='win32'||!(s.mode&0o077)))
 }else closeSync(openSync(file,'wx',0o600))
 const db=new DatabaseSync(file)
 try{
  db.exec('PRAGMA busy_timeout=3000;PRAGMA synchronous=FULL;CREATE TABLE IF NOT EXISTS inbox(source TEXT,dest TEXT,id TEXT,sha TEXT,arrived INTEGER,body BLOB,PRIMARY KEY(source,dest,id)) STRICT;')
  const keys=[p.source,p.destination,p.id]
  db.exec('BEGIN IMMEDIATE')
  const t=clock()
  live(p,t)
  const prior=db.prepare('SELECT * FROM inbox WHERE source=? AND dest=? AND id=?').get(...keys)
  if(prior){
   must(prior.sha===p.sha256&&Buffer.from(prior.body).equals(body),409)
   live(p,prior.arrived)
  }else db.prepare('INSERT INTO inbox VALUES(?,?,?,?,?,?)').run(...keys,p.sha256,t,body)
  db.exec('COMMIT')
  db.exec('BEGIN IMMEDIATE')
  const at=clock()
  live(p,at)
  must(at>=t)
  const {n}=db.prepare('SELECT count(*) AS n FROM inbox WHERE source=? AND dest=? AND id=? AND sha=? AND body=? AND arrived>=? AND arrived<? AND arrived<=?')
    .get(...keys,p.sha256,body,p.start,p.end,at)
  const signed=signObservation(p,receiver.signing,at,n)
  db.exec('COMMIT')
  return signed
 }finally{db.close()}
}
