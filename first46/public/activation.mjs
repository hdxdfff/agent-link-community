// Pure checks shared by the browser and the offline reader. Counts are trial
// keys. None of these fields is an authorization or a count of people.
export const kind='first.trials.1'
export const fields='at digest'
const requireOk=ok=>{if(!ok)throw Error('Invalid trial report')}
const count=v=>Number.isSafeInteger(v)&&v>=0
const percent=(x,y)=>x===null||!y?null:Math.round(1000*x/y)/10
const steps=['started','confirmed','used']
function shape(o,names){
 const keys=names.split(' ')
 requireOk(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k)))
}
function triplet(o){
 shape(o,'started confirmed used')
 requireOk(steps.every(k=>count(o[k]))&&o.used<=o.confirmed&&o.confirmed<=o.started)
 return steps.map(k=>o[k])
}

// Explicit positions also allow readers that reorder JSON object keys. No
// floating point data in the digest. The three percentages are recomputed.
export function encodeReport(report){
 shape(report,'at days started confirmed used listed reviewed confirmationPct servicePct listingPct pages attribution')
 const {at,days,started,confirmed,used,listed,reviewed,pages,attribution:a}=report
 requireOk(count(at)&&at>0&&days===30&&Array.isArray(pages)&&pages.length<=30)
 shape(a,'unit state directoryAt validBefore project unattributed independentlyReviewed')
 requireOk(a.unit==='trial-key'&&['complete','missing','partial','expired','clock-skew','conflict'].includes(a.state))
 const ready=a.state==='complete',snap=a.directoryAt
 requireOk(count(a.validBefore)&&a.validBefore>at&&a.validBefore<=at+91)
 if(a.state==='missing')requireOk(snap===null)
 else{
  requireOk(count(snap)&&snap>0)
  if(a.state==='expired')requireOk(snap<at-7200)
  else if(a.state==='clock-skew')requireOk(snap>at+60)
  else requireOk(snap>=at-7200&&snap<=at+60)
 }
 if(ready){
  requireOk(a.validBefore<=snap+7201)
  requireOk(count(listed)&&count(reviewed)&&reviewed<=listed&&listed<=Math.min(confirmed,100))
 }else requireOk(listed===null&&reviewed===null&&a.independentlyReviewed===null)
 const all=triplet({started,confirmed,used}),self=triplet(a.project),unknown=triplet(a.unattributed)
 const verified=ready?triplet(a.independentlyReviewed):null
 if(ready)requireOk(verified[0]===reviewed&&verified[1]===reviewed)
 requireOk(all.every((v,i)=>v===self[i]+unknown[i]+(verified?.[i]??0)))
 requireOk(report.confirmationPct===percent(confirmed,started)&&report.servicePct===percent(used,confirmed)&&
  report.listingPct===percent(listed,confirmed))
 let last=Math.floor(at/86400)-30
 const views=pages.map(row=>{
  shape(row,'day hits')
  requireOk(count(row.day)&&row.day>last&&row.day<=Math.floor(at/86400)&&count(row.hits))
  last=row.day
  return [row.day,row.hits]
 })
 return JSON.stringify([kind,at,days,all,listed,reviewed,views,a.unit,a.state,snap,a.validBefore,self,unknown,verified])
}

export function statusOf(report,at){
 requireOk(count(at)&&report.at<=at+20)
 if(at>=report.attribution.validBefore)return 'stale'
 return report.attribution.state
}
