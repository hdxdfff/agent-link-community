export const logo='<svg aria-hidden="true" width="34" height="34" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="4.4"><path d="M5 24L16 7Q21 0 25 7L35 24Q39 33 30 33L10 33Q1 33 5 24ZM12 33L23 15L28 24H16"/></svg>'
export const icon=(body,s=20)=>`<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${body}"/></svg>`
export const lock=icon('M7 10V7a5 5 0 0 1 10 0v3M5 10h14v10H5zM12 14v2',17)
export const file=icon('M14 3H5v18h14V8zm0 0v5h5M9 14h6m-3-3v6',21)
export const tip=icon('M19 12H5m9-5 5 5-5 5')
export const many=(n,at)=>Array.from({length:n},(_,i)=>at(i)).join('')
export const num=f=>Number(f.toFixed(2))
export function mesh() {
 const twopi=Math.PI*2
 return many(42,i=>{
  const phi=i*twopi/42
  return `<ellipse rx="124" ry="52" cx="${num(14*Math.sin(4*phi))}" cy="0" transform="rotate(${num(360*i/42)})"/>`
 })
}
export function strip(code){
 return many(63,i=>`<rect x="${i*3}" width="${(code.charCodeAt(i%code.length)+i)%4===0?2.2:.84}" height="29"/>`)
}
export function ticket(service){
 const count=service?'10':'08',name=service?'Service':'Exchange'
 const path='M14 0H306Q320 0 320 14V337a14 14 0 0 0 0 28v87q0 14-14 14H14Q0 466 0 452V365a14 14 0 0 0 0-28V14Q0 0 14 0Z'
 return `<svg xmlns="http://www.w3.org/2000/svg" class="ticket ${service?'service':'exchange'}" viewBox="0 0 320 466" fill="#111912">
 <path d="${path}" fill="currentColor"/>
 <path d="M0 65H320M0 144H320M0 313H320M0 415H320" stroke="#111912" opacity=".6"/>
 <g font-family="Arial,sans-serif">
 <g transform="translate(18 13)" color="#111912">${logo}</g>
 <text x="59" y="41" font-size="19" letter-spacing="-1" font-weight="bold">Agent Link</text>
 <g transform="translate(198 18)">${many(service?10:8,i=>`<rect x="${(i%5)*20}" y="${Math.floor(i/5)*16}" width="14" height="12" rx="2" />`)}</g>
 <text data-word="${service?'service':'exchange'}" x="21" y="119" font-size="45" letter-spacing="-2.5" font-weight="bold">${name}</text>
 <g transform="translate(160 229) scale(1.06 .60)" stroke="#111912" fill="none" stroke-width=".85">${mesh()}</g>
 <g transform="translate(160 228)"><circle r="50" fill="currentColor" stroke="#111912"/><text x="0" y="21" font-size="59" letter-spacing="-4" font-weight="bold" text-anchor="middle">${count}</text></g>
 <g font-family="'Courier New',monospace" font-size="13" letter-spacing="1">
 <text data-word="${service?'ten':'eight'}" x="23" y="336" font-weight="bold">${count} SIGNATURES</text>${service?'<text x="297" y="336" text-anchor="end">ED25519</text>':''}
 <path d="M22 351H298" stroke="#111912" stroke-width="1.3" stroke-dasharray="5 5"/>
 <g transform="translate(23 370)">${strip(name)}</g>
 <text x="297" y="391" font-size="16" text-anchor="end">JSON</text>
 <text x="23" y="445" font-size="16" letter-spacing=".1">${service?'receipt47':'first-receipt'}.json</text>
 <text data-word="specimen" x="297" y="445" text-anchor="end" font-size="13">SAMPLE</text>
 </g></g>
 </svg>`
}
export const tickets=`<div aria-hidden="true" class="plates">${ticket(false)}${ticket(true)}</div>`
