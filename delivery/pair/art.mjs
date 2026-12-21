// Original matched stubs. Decorative engraved lines, no scannable data.
const many=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('')
const img=(defs,shapes,h=300)=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 390 '+h+'" aria-hidden="true"><defs>'+defs+'</defs>'+shapes+'</svg>'
const grad=(name,colors,x=0,y=1)=>'<linearGradient id="'+name+'" x2="'+x+'" y2="'+y+'">'+colors.split(' ').map((c,i,l)=>'<stop offset="'+(i/(l.length-1))+'" stop-color="'+c+'"/>').join('')+'</linearGradient>'
const draw=(d,w=22)=>'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="'+w+'" height="'+w+'" stroke="currentColor" fill="none" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>'
const logo=draw('<g stroke-width="2.8" transform="rotate(-36 12 12)"><rect x=".9" y="6" width="13" height="12" rx="6"/><rect x="10" y="6" width="13" height="12" rx="6"/></g>',27)
const back=draw('<path d="M14 5l-7 7 7 7M7 12h14"/>')
const folder=draw('<path d="M2 19V6a2 2 0 0 1 2-2h5l3 3h7a2 2 0 0 1 2 2v2M2 19l2-7q.4-1 1.5-1H22l-2 7a2 2 0 0 1-2 1.5H3q-.9 0-1-.5Z"/>')
const shield=draw('<rect x="5" y="10" width="14" height="10.5" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v2.5"/>',17)
const defs=grad('mint','#d2ff59 #aff8b0',.78)+grad('iris','#e4d7ff #9b8afb',.48)
const t=(n,col,side)=>`
<g transform="translate(${side===1?193:197},51) rotate(${side===1?-8:8}) scale(${side},1)">
<path fill="#0c0b12" stroke="#4e465e" d="M-7 25H-140Q-145 25-145 32V216H-7Z"/>
<path fill="url(#${col})" d="M-1 0H-149Q-160 0-160 12V134a11 11 0 0 1 0 22v41q0 11 11 11H-1V178${many(11,i=>'v-4a5 5 0 0 1 0-10')}V0Z"/>
<path d="M-145 145H-14" fill="none" stroke="#282535" stroke-width="1.2" stroke-dasharray="5 4"/>
<g transform="translate(-82,81) rotate(-36)">
<rect x="-39" y="-26" width="66" height="54" rx="27" fill="none" stroke="#1c1923" stroke-width="13"/>
<rect x="1" y="-26" width="66" height="54" rx="27" fill="none" stroke="#1c1923" stroke-width="13"/>
</g>
<g fill="none" stroke="#2b223e" stroke-width="1.05">
 ${many(10,i=>'<path d="M-138 '+(162+i*2.4)+'q15 -10 30 0t30 0t30 0t30 0"/>')}</g>
<g transform="translate(-83 26) scale(${side},1)">
 <text x="-58" y="0" font-family="monospace" font-weight="bold" font-size="13" letter-spacing="2.2" fill="#151220">${n}</text>
 <path d="M46 -10h14m-7 -7v14" stroke="#1c1923" stroke-width="2.4"/>
</g>
</g>`
const picture=`<g transform="translate(195,152)" fill="none" stroke="#514871" stroke-width=".8">
${many(7,i=>'<ellipse rx="'+(188+7*i)+'" ry="'+(54+11*i)+'" transform="rotate('+(-33+i*7)+')"/>')}</g>`+
 t('LINK','mint',1)+t('SUMMIT','iris',-1)+`
 <g transform="translate(195 137)"><circle r="37" fill="#271e37" stroke="#f2eaff" stroke-width="2"/>
 <circle r="30" fill="none" stroke="#bdb2da" stroke-dasharray="2 3"/>
 <path d="M-16 -8h30l-7 -7M16 8h-30l7 7" fill="none" stroke="#f7f0fe" stroke-linecap="round" stroke-linejoin="round" stroke-width="4"/>
 </g>`
export const scene=img(defs,picture,298)

export const icon=name=>({back,shield,logo,folder})[name]
