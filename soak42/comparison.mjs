// Node CLI only. This module is not part of the sampling Worker.
import {readFileSync} from 'node:fs'
import {isDeepStrictEqual} from 'node:util'
import {assess,end} from './protocol.mjs'
const read=url=>JSON.parse(readFileSync(new URL(url,import.meta.url)))
const pins=read('../federation/pins.json')
const anchor=read('first.json')
function requireThat(ok,why){if(!ok)throw Error(why)}
function inspect(record,clock){
 requireThat(record?.run===anchor.run&&record.start===anchor.start,'Unexpected week')
 const rows=record.rows
 requireThat(Array.isArray(rows)&&rows.length>0&&rows.length<=end+1&&record.cursor===rows.length,'Unexpected study cursor')
 requireThat(rows.length!==end+1||record.next===null,'Alarm still armed after the final sample')
 const outcome=assess(record,clock??rows.at(-1).at,pins)
 requireThat(isDeepStrictEqual(rows[0],anchor.rows[0]),'First observation differs from the published anchor')
 return outcome
}
// An older file may be a valid standalone observation without being a valid
// continuation. Keep the two verdicts separate and never rewrite either file.
export function compareWeek(report,{now,previous}={}){
 const result=inspect(report,now)
 let matched=1
 for(const earlier of [now==null?undefined:read('checkpoint.json'),previous]){
  if(earlier===undefined)continue
  const baseline=inspect(earlier)
  requireThat(baseline.status!=='failed','Baseline contains an incomplete or failed observation')
  requireThat(result.samples>=baseline.samples,'Rollback detected: fewer samples than the baseline')
  for(const [i,row] of earlier.rows.entries())
   requireThat(isDeepStrictEqual(report.rows[i],row),'Previously recorded observation changed at slot '+i)
  matched=Math.max(matched,baseline.samples)
 }
 return {...result,snapshotOnly:now==null,matched}
}
