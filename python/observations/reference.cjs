// Synthetic fixture for two nonnegative counts with no other fields.
// No browser, model, network or production authorizer required for the comparison.
'use strict'

function compare(observed, total) {
  const count=n=>Number.isSafeInteger(n) && n>=0
  if (!Array.isArray(observed) || observed.length!==2 || !count(observed[0]) ||
      !count(observed[1]) || !count(observed[0]+observed[1]) ||
      (total!==null && !count(total))) throw TypeError('expected two counts and a count or null')
  const [zone,wing]=observed
  function field(n) {
    if (total===null) return 'unknown'
    if (n>total) return 'unequal'
    return total===0?'equal':'unknown'
  }
  return {
    observed:{zone,wing}, referenceTotal:total,
    total:total===null?'unknown':(zone+wing===total?'equal':'unequal'),
    zone:field(zone), wing:field(wing)
  }
}

// Test-only DOM target. The same controls, table and export handler survive all transitions.
function mount(comparison) {
  const chooser=document.querySelector('select')
  const body=document.querySelector('tbody')
  const copies=[[2,0],[2,0]]
  let report
  function refresh() {
    const total=chooser.value==='absent'?null:Number(chooser.value)
    report=copies.map(pair=>comparison(pair,total))
    body.replaceChildren()
    for (const [i,r] of report.entries()) {
      const row=body.insertRow()
      const label=r.referenceTotal===null?'unavailable':'confirmed '+r.referenceTotal
      for (const text of [i+1,r.observed.zone,r.observed.wing,label,r.total,r.zone,r.wing]) {
        row.insertCell().textContent=String(text)
      }
    }
  }
  chooser.addEventListener('change',refresh)
  document.querySelector('button').addEventListener('click',()=>{
    const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json'})
    const link=document.createElement('a')
    link.href=URL.createObjectURL(blob)
    link.download='comparison.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),0)
  })
  refresh()
}
module.exports={compare,mount}
