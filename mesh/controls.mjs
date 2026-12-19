export const controls=`const qs=s=>document.querySelector(s)
const btns=[...document.querySelectorAll('[data-filter]')]
for(const button of btns)button.onclick=()=>{
 for(const b of btns)b.setAttribute('aria-pressed',String(b===button))
 const rows=[...document.querySelectorAll('tbody tr')]
 for(const row of rows)row.hidden=button.dataset.filter!=='all'&&row.dataset.from!==button.dataset.filter
 qs('#empty').hidden=rows.some(row=>!row.hidden)
}
qs('#refresh').onclick=()=>{qs('#refresh').textContent='Refreshing…';location.reload()}
const contents=qs('#evidence').textContent
if(contents==='{}'){qs('#snapshot').hidden=true}
else qs('#snapshot').href=URL.createObjectURL(new Blob([contents],{type:'application/json'}))
`
