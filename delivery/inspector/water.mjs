export function water(){
 const range=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('')
 const fish=(n,main,light,line,patch,shadow)=>`
 <g transform="rotate(${n} 190 158)">
 <use href="#finA" fill="${main}"/>
 <g stroke="${line}" stroke-width=".9" stroke-linecap="round" fill="none" opacity=".76">
  ${range(9,i=>`<path d="M130 108Q${157+i*1.7} ${126+i*.35} ${142+i*4} ${146-i*2}"/>`)}
 </g>
 <path d="M242 79c1-17 9-41 29-48-2 13 3 19-1 30-5 13-16 17-28 18Z" fill="${main}"/>
 ${range(6,i=>`<path d="M245 76 Q${259+i*1.75} ${60+i*.8} ${262+i*1.6} ${37+i*3}" stroke="${line}" fill="none" stroke-width=".7"/>`)}
 <g transform="translate(272 68) rotate(1)">
  <path d="M0 17C34 -5 42 29 83 -12C71 14 61 32 28 30C50 39 63 53 66 84C47 52 16 57 9 30Z" fill="${main}"/>
  <path d="M6 17Q43 11 56 10Q27 20 24 27L37 40Q21 38 12 28Z" fill="${patch}" opacity=".86"/>
  <g stroke="${line}" stroke-width=".83" fill="none" opacity=".76">
  ${range(9,i=>`<path d="M14 ${13+i*1.65}Q${58+i} ${28+i*.8} ${76-i*2.7} ${-3+i*4}"/><path d="M${11+i} ${27-i*.35}Q${22+i*3.7} ${43-i*1.7} ${44+i*2.55} ${56+i*2.42}"/>`)}
  </g>
 </g>
 <use href="#body" fill="${main}"/>
 <g clip-path="url(#skin)">
 <path d="M47 125Q111 96 135 85T232 59Q263 62 298 99L264 114Q194 82 170 118T39 169" fill="${shadow}" opacity=".52"/>
 <path d="M59 105C78 106 74 70 109 64S95 46 134 50C107 50 156 66 128 80C94 98 122 98 98 106C87 109 85 126 73 121Z" fill="${patch}"/>
 <path d="M156 44C165 13 253 29 235 55C231 61 207 53 212 70C202 104 187 67 162 92C139 95 160 75 152 65Q170 53 156 44Z" fill="${patch}"/>
 <path d="M246 46C249 64 227 52 234 83Q250 95 268 75Q263 65 284 69L277 51Z" fill="${patch}"/>
 <path d="M67 127C96 99 146 75 186 66S263 72 295 88" fill="none" stroke="${light}" stroke-width="1.6" opacity=".55"/>
 <g stroke="${line}" stroke-width=".85" fill="none" opacity=".54">
 ${range(23,i=>{let x=115+i*7.7,y=53+(x-206)**2*.0042;return `<g transform="translate(${x} ${y}) rotate(${(x-205)*.47})">${range(9,j=>`<path d="M${(j%2)*4} ${j*7-30}q8 5 0 10"/>`)}</g>`})}
 </g>
 <path d="M65 100Q108 32 201 34" fill="none" stroke="${light}" stroke-width="5" opacity=".65"/>
 </g>
 <path d="M114 66C102 78 121 80 117 96L109 116M110 67C100 78 116 79 113 95" stroke="${line}" stroke-width="1.35" fill="none"/>
 <path d="M111 69C120 59 111 36 141 21C153 47 141 55 111 69Z" fill="${main}"/>
 <g stroke="${line}" opacity=".8" stroke-width=".83" fill="none">
 ${range(8,i=>`<path d="M115 65 Q${132+i*2.6} ${29+i*3.8} ${136+i*1} ${24+i*2}"/>`)}
 </g>
 <path d="M136 62Q191 15 249 55Q205 48 169 62Z" fill="${main}"/>
 <path d="M143 59Q186 34 234 50Q192 40 164 59Z" fill="${patch}"/>
 <path d="M140 60Q189 32 241 51" fill="none" stroke="${line}" stroke-width="1.5"/>
 ${range(16,i=>`<path d="M${156+i*4} ${56-(i/2)}l8 -12" stroke="${line}" stroke-width=".72"/> `)}
 <g transform="translate(84 102)"><circle r="8.3" fill="${light}"/><circle r="5.6" fill="#062f65"/><circle cx="-1.5" cy="-1.5" r="1.85" fill="#fff9df"/></g>
 <path d="M69 121q3 4 13 -3" fill="none" stroke="${line}" stroke-width="2"/>
 <circle cx="72" cy="114" r="1.45" fill="${line}"/>
 <path d="M63 128Q26 113 31 85M62 129Q47 127 37 135" fill="none" stroke="${light}" stroke-linecap="round" stroke-width="1.55"/>
 <g transform="translate(62 149) rotate(16)">
   <rect x="-23" y="-17" width="46" height="34" rx="3" fill="#031c58" opacity=".25" transform="translate(2 4)"/>
   <rect x="-23" y="-17" width="46" height="34" rx="3" fill="#ffedb9"/>
   <path d="M-23 16L0 -1L23 16" stroke="#f29657" stroke-width="1.3" fill="#fff2d2"/>
   <path d="M-23 -15L0 4L23 -15" stroke="#ad583c" stroke-width="1.9" fill="#fff8e5"/>
   <circle cx="0" cy="3" r="4" fill="#e44d25"/>
 </g>
 </g>`
 const streams=`<g fill="none" stroke-linecap="round">${range(10,i=>`<path d="M${8+i*3} ${179-i*.8}C${19+i*3.8} ${20+i*3} ${149+i*4.3} ${-14+i} 236 ${25+i*2.2}" stroke="#75d4ff" stroke-width="${i%5===0?1.45:.78}" opacity="${.2+i*.056}"/>`)}
 <path d="M30 189C54 300 202 313 246 270" stroke="#95d8ff" opacity=".78" stroke-dasharray="1 8" stroke-width="2.7"/>
 <path d="M84 167C108 110 185 80 238 119Q275 148 252 168" stroke="#77beff" stroke-width="1.5" opacity=".7"/>
 <path d="M89 186C118 261 211 227 226 214" stroke="#90ecff" opacity=".37"/>
 </g>`
 return `<svg class="waters" width="380" height="316" viewBox="0 0 380 316" aria-hidden="true">
 <defs>
 <path id="body" d="M57 129C58 82 120 48 151 41C209 28 248 36 290 83Q297 89 288 99C227 59 204 99 166 111C133 121 112 129 68 134Q56 135 57 129Z"/>
 <path id="finA" d="M119 102Q121 148 147 151Q173 144 181 129C154 126 141 102 119 102Z"/>
 <clipPath id="skin"><use href="#body"/></clipPath>
 </defs>
 ${streams}<g transform="rotate(180 190 158)">${streams}</g>
 ${range(25,i=>`<circle cx="${190+174*Math.cos(i*2.43)}" cy="${158+127*Math.sin(i*2.43)}" r="${i%7===0?3.7:i%3+1}" fill="#c8f2ff" opacity="${i%4*.14+.46}"/>`)}
 ${fish(0,'#fff5cc','#fffcef','#93634e','#f3502e','#f8cc9d')}
 ${fish(180,'#ff592e','#fffbe4','#932710','#ffedcb','#b2281f')}
 <g fill="#fff8df" font-size="14" font-weight="700" text-anchor="middle">
  <text id="askLabel" x="115" y="169">请求</text><text id="replyLabel" x="265" y="156">回复</text>
 </g>
 <g transform="translate(190 158)" fill="none" stroke="#fff4cf" stroke-linecap="round" stroke-linejoin="round">
 <circle r="29" stroke-dasharray="1 6.14" stroke-width="2.1"/>
 <path d="M-16 -7H14M8 -13L14 -7L8 -1M16 7H-14M-8 1L-14 7L-8 13" stroke-width="4"/>
 </g></svg>`
}
