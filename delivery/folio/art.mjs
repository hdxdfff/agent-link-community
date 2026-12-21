export function multi(n,f){return Array.from({length:n},(_,i)=>f(i)).join('')}
export const hex=(type='brand')=>{
const s={brand:'<g transform="rotate(-34 12 12)" stroke-width="2.6"><rect x="1.5" y="7.2" width="13.7" height="9.6" rx="4.8"/><rect x="8.8" y="7.2" width="13.7" height="9.6" rx="4.8"/></g>',
lock:'<rect x="4.8" y="10" width="14.4" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 15v2"/>',
folder:'<path d="M3 17V6Q3 4 5 4H9L12 7H18Q20 7 20 9V10M3 18L5 11.5Q5.5 10 7 10H20.4Q22 10 21.5 11.6L19.5 18.5Q19 20 17 20H5Q3 20 3 18Z"/>',
chev:'<path d="M5 12h14m-6-6 6 6-6 6"/>',plus:'<path d="M5 12h14M12 5v14"/>'}
return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">'+s[type]+'</svg>'
}
export function rng(x){return ()=>((x=(Math.imul(1664525,x)+1013904223)>>>0)/4294967296)}
export const env=(x,y,deg,s,light='#fffbde',dark='#ed9b46',line='#342224')=>`<g transform="translate(${x} ${y}) rotate(${deg}) scale(${s})" stroke-width=".85" stroke="${line}" stroke-linejoin="round"><path d="M-16-10H16V10H-16Z" fill="${light}"/><path d="M-16 10L0-2L16 10Z" fill="${dark}"/><path d="M-16-10L0 3L16-10Z" fill="${light}"/><circle cy="2" r="2" fill="${line}" stroke="none"/></g>`
const r=rng(637)
const cliff=(flip,x,y,s)=>`<g transform="translate(${x} ${y}) scale(${s*flip} ${s})">
<path d="M-125 -6L-91-5L-68-16L-50-10L-22-6L-1-8L28 0L43 20L36 22L56 45L10 88H-119Z" fill="#121d40"/>
<path d="M20-2L31 4L43 19L39 20L34 18L47 39L29 32L16 10L-15-8L6-5L-5 0Z" fill="#e24e40"/>
<path d="M-110-5L-68-16L-27-2L-2-9L25-1L37 13L19 2L2 2L-5 10L-37 0L-48-4L-79-2Z" fill="#f6ac59"/>
${multi(28,i=>{let a=Math.floor(-80+r()*98),b=Math.floor(4+r()*33);return '<path d="M'+a+' '+b+'l'+Math.round(3+r()*9)+' '+Math.round(r()*12-1)+'" fill="none" stroke="#aa5754" stroke-width=".72"/>'})}
<path fill="#fff3bd" d="M-37-21H9V-5H-37Z"/><path fill="#bd4135" d="M-42-20L-31-30H7L10-20Z"/><path fill="#662c46" d="M-39-19L-30-27L-22-19V-4H-39Z"/><path fill="#1b2441" d="M-12-16h5v7h-5zM-3-16h5v7h-5z"/><path fill="#ffd878" d="M-34-16h5v11h-5z"/>
<path d="M-16-5L-9-68H8L15-5Z" fill="#ffe8bd"/><path d="M-9-66H-1L-5-6H-16Z" fill="#a5515a"/><path d="M-16-11L-15-23L12-33L14-20Z M-12-44L-10-55L8-62L10-51Z" fill="#e34d35"/><path d="M2-45h3v6H2zM4-22h3v6H4z" fill="#1e2340"/>
<rect x="-13" y="-72" width="25" height="6" fill="#15203f"/><path d="M-14-77H14M-13-77v7M13-77v7M-9-72v-14H9v14" stroke="#1e3049" fill="none" stroke-width="1.3"/>
<path d="M-11-87L0-96L11-87Z" fill="#c63f35"/><path d="M0-95v-8" stroke="#17223d" stroke-width="1.7"/>
<circle cy="-103" r="2" fill="#ef9f4a"/><rect x="-5" y="-85" width="10" height="12" rx="2" fill="#fff7b3"/><circle cy="-79" r="26" fill="url(#halo)"/>
</g>`
const f=(n)=>Number(n.toFixed(1))
const sky=multi(87,i=>{let x=f(r()*390), y=f(r()*151),a=f(r()*1.05+.18);return i%9===0?`<path d="M${x} ${y}l1-5 1 5 4 1-4 1-1 5-1-5-4-1Z" fill="#fff2bb"/>`:`<circle cx="${x}" cy="${y}" r="${a}" fill="#ffdfb6" opacity="${f(.2+r()*.74)}"/>`})
const water=multi(137,i=>{const y=f(r()*84+206),x=f(r()*397-3);return `<path d="M${x} ${y}q3 -1.2 7 0t${f(r()*27+1)} -.6" stroke="${Math.abs(x-192)<(284-y)*.61+5?(i%2?'#ffc46a':'#ff854b'):'#4982a7'}" opacity="${f(.37+r()*.62)}" stroke-width="${f(.6+r()*1.4)}" fill="none"/>`})
export const art=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 390 311" role="img" aria-label="两岸的灯塔分别照亮信件">
<defs>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#101735"/><stop offset=".37" stop-color="#333d77"/><stop offset=".68" stop-color="#ba525a"/><stop offset="1" stop-color="#ffb260"/></linearGradient>
<linearGradient id="sea" x2="0" y2="1"><stop stop-color="#376886"/><stop offset=".5" stop-color="#0f3155"/><stop offset="1" stop-color="#101735"/></linearGradient>
<linearGradient id="lower" x2="0" y2="1"><stop stop-color="#101735" stop-opacity="0"/><stop offset=".97" stop-color="#101735"/></linearGradient>
<radialGradient id="halo"><stop stop-color="#fff7a9"/><stop offset="1" stop-color="#ffb147" stop-opacity="0"/></radialGradient>
<radialGradient id="moon"><stop stop-color="#ffeab0"/><stop offset="1" stop-color="#ffd68b"/></radialGradient>
</defs>
<rect width="390" height="205" fill="url(#sky)"/>
${sky}
<g fill="none" stroke="#ffbf7a" stroke-width=".5">
${multi(7,i=>`<circle cx="195" cy="114" r="${81+i*i*.93}" opacity="${f(.8-i*.08)}"/>`)}</g>
<circle fill="url(#moon)" cx="195" cy="114" r="77"/>
<path d="M52 139L100 110L126 138L155 106L190 148L222 110L239 119L260 95L296 129L328 138V203H45Z" fill="#f69e54"/>
<path fill="#fff1b9" d="M141 121L155 106L174 129L158 119L156 127L149 118Z M241 117L260 95L282 117L265 110L267 119L256 108L255 116L252 112Z"/>
<path d="M-2 146L58 118L111 143L143 131L183 164L228 138L278 123L316 101L391 139V206H-2Z" fill="#c35446"/>
<path d="M5 140L51 156L75 135L127 151L155 178L139 179L178 205H2Z M216 205L273 166L307 158L339 127L391 151V205Z" fill="#562f52"/>
<path d="M-3 157L87 168L120 184L113 190L153 205H-1Z M248 205L286 174L349 152L390 160V205Z" fill="#28365d"/>
<g fill="#fff5c0"><path d="M56 128L183 41L193 71Z" opacity=".85"/><path d="M324 99L201 37L201 68Z" opacity=".83"/></g>
<g fill="none" stroke-width="1.65" stroke-linecap="round">
<path d="M63 125Q112 47 172 36" stroke="#fffbdb" stroke-dasharray="3 5"/>
<path d="M317 95Q265 32 219 40" stroke="#c9f1ff" stroke-dasharray="3 5"/>
</g>
${env(169,46,-17,1.66,'#fff8de','#f3b15e','#9d2e2d')}
${env(222,54,14,1.66,'#f3fcff','#94ccf1','#1d4070')}
<path d="M0 203H390V311H0Z" fill="url(#sea)"/>
${water}
${cliff(1,56,211,1.06)}${cliff(-1,324,195,1.21)}
<path fill="#fffae0" d="M171 213Q188 202 193 174L193 214Z"/><path fill="#ffa460" d="M196 215V184L209 215Z"/><path d="M166 217H216L208 223H174Z" fill="#121937"/>
<path d="M113 99q9-4 14 4q3-9 16-9q-10 3-15 13q-6-7-15-8M247 86q7-3 12 2q4-8 14-8q-11 5-13 12q-6-5-13-6" fill="#24365d"/>
<rect y="229" width="390" height="82" fill="url(#lower)"/></svg>`
