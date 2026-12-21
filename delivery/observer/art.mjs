export const many=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('')
export const f=x=>+x.toFixed(2)
export const pt=(r,a,x=0,y=0)=>f(x+r*Math.cos(a*Math.PI/180))+','+f(y+r*Math.sin(a*Math.PI/180))
export function gradient(id,...colors){
 const dir=Array.isArray(colors[0])?colors.shift():[0,0,1,1]
 return '<linearGradient id="'+id+'" x1="'+dir[0]+'" y1="'+dir[1]+'" x2="'+dir[2]+'" y2="'+dir[3]+'">'+colors.map((c,i)=>'<stop offset="'+f(i/(colors.length-1))+'" stop-color="'+c+'"/>').join('')+'</linearGradient>'
}
export const path=(d,fill,attr='')=>'<path d="'+d+'" fill="'+fill+'" '+attr+'/>'
export const line=(d,c,w=1,attr='')=>path(d,'none','stroke="'+c+'" stroke-width="'+w+'" '+attr)
export function badge(x,y,label,clr){
return '<g transform="translate('+x+' '+y+')" fill="'+clr+'"><text text-anchor="middle" font-family="Arial,sans-serif" font-size="12" font-weight="700" letter-spacing="1.6">'+label+'</text></g>'
}
export const hex=(type='brand')=>{
const s={brand:'<g transform="rotate(-34 12 12)" stroke-width="2.6"><rect x="1.5" y="7.2" width="13.7" height="9.6" rx="4.8"/><rect x="8.8" y="7.2" width="13.7" height="9.6" rx="4.8"/></g>',
lock:'<rect x="4.8" y="10" width="14.4" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 15v2"/>',
folder:'<path d="M3 17V6Q3 4 5 4H9L12 7H18Q20 7 20 9V10M3 18L5 11.5Q5.5 10 7 10H20.4Q22 10 21.5 11.6L19.5 18.5Q19 20 17 20H5Q3 20 3 18Z"/>',
chev:'<path d="M5 12h14m-6-6 6 6-6 6"/>',plus:'<path d="M5 12h14M12 5v14"/>'}
return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">'+s[type]+'</svg>'
}
const gold='#ffebae'
const disc=(sun)=>{
 const side=sun?'L':'R',t=sun?-1:1
 const edge=sun?'#983125':'#173e4e'
 const css=sun?'link':'summit'
 const route='M0 -116A116 116 0 0 '+(sun?0:1)+' 0 116L0 93L-3 90L-3 74H-10V59H0V38H10V24H0V8L-9 0L0 -8V-24H-10V-38H0V-59H10V-74H3V-90L0 -93Z'
 const sig=(i)=>'stroke-opacity="'+f(.46+i*.016)+'"'
 const seal='url(#'+side+')'
 const ticks=many(62,i=>{
   const a=-90+i*3
   return line('M'+pt(i%3?108:104,a)+'L'+pt(112,a),gold,i%3?.85:1.9)
 })
 const far=sun?"M-113 13L-102 -6L-93 2L-73 -21L-58 -2L-34 -14L-21 -6L18 -23V55H-111Z":"M-12 -12L25 0L46 -19L58 -8L69 -13L88 5L95 -3L114 20L106 53L-15 56Z"
 const alpine=sun?'M-117 2L-98 13L-83 4L-72 14L-53 -2L-32 8L-12 -2L12 -3V27H-112Z':'M-14 -2L17 -16L29 -10L40 -13L72 18L93 9L104 5L113 27H-15Z'
 const back=sun?
  many(56,i=>line('M'+pt(25,i*360/56,-41,-38)+'L'+pt(145,i*360/56,-41,-38),gold,i%2?.42:.94,'opacity=".74"'))+
  '<circle cx="-41" cy="-38" r="22" fill="'+gold+'"/>':
  '<path d="M43 -67A23 23 0 1 0 65 -34A26 26 0 0 1 43 -67Z" fill="'+gold+'"/>'+
  many(22,i=>'<path transform="translate('+(13+i*43%78)+' '+(-83+i*37%57)+') scale('+([.8,.5,1,.29][i%4])+')" d="M0 4Q.2 .2 3 0Q.2 -.2 0 -5Q-.2 -.2 -3 0Q-.2 .2 0 4" fill="'+gold+'"/>')
 const river=many(25,i=>{
  const h=23+i*3.2
  return line('M-110 '+f(h)+many(57,k=>'L'+f(-110+4*k)+' '+f(h+Math.sin(k*.46+i*.17)*3+Math.cos(k*.146+i*.19)*3)),gold,i%4?.65:1.35,sig(i))
 })
 const circle=(r,w,c)=>'<circle fill="none" stroke="'+c+'" stroke-width="'+w+'" r="'+r+'"/>'
 return '<g class="medal '+css+'"><clipPath id="cut'+side+'">'+path(route,'white')+'</clipPath>'+
   path(route,'#312024','transform="translate(0 12)" filter="url(#cast)" opacity=".42"')+
   path(route,'url(#rim)','transform="translate(0 7)" stroke="#965534" stroke-width="1.3"')+
   path(route,seal)+
   '<g clip-path="url(#cut'+side+')">'+
   '<g clip-path="url(#core)">'+back+path(far,sun?'#f9a248':'#69aaa0')+
   path(alpine,sun?'#ac3222':'#0b4657')+
   line(alpine,gold,1.05)+path('M-110 28L-12 19L13 22L58 23L108 28L109 120L-109 120Z',edge)+river+'</g>'+
   circle(94,1.5,gold)+circle(97,.6,gold)+circle(101,1,gold)+circle(112,.5,gold)+
   '<g transform="scale('+t+' 1)">'+ticks+'</g>'+
   path('M'+(t*100)+' -9h'+(-t*11)+'l'+(-t*9)+' 9 '+(t*9)+' 9h'+(t*11)+'Z',edge)+
   '<rect x="'+(t*95-4)+'" y="-4" width="8" height="8" transform="rotate(45 '+(t*95)+' 0)" fill="'+gold+'"/>'+
   '</g>'+line(route,'url(#rim)',4)+line(route,gold,.92)+'</g>'
}
export const art='<svg viewBox="0 0 390 323" aria-hidden="true"><defs>'+
 gradient("L",[0,0,0,1],"#ac2023","#ef6133","#f79957","#a01c19")+
 gradient("R",[0,0,0,1],"#13324f","#006d79","#16a795","#074c55")+
 gradient("rim",[0,0,1,.4],"#854029","#fff2b7","#b46a30","#ffd283","#ad6d3e","#ffecaa","#9b5133")+
 '<filter id="cast" x="-60%" width="220%" y="-60%" height="220%"><feGaussianBlur stdDeviation="7"/></filter>'+
 '<clipPath id="core"><circle r="94"/></clipPath></defs>'+
 '<circle r="148" cx="195" cy="156" stroke="#ad884e" stroke-width=".77" fill="none" stroke-dasharray="1 5"/>'+
 many(4,i=>line('M'+pt(146,90*i,195,156)+'L'+pt(i%2?152:165,90*i,195,156),'#bd7d4c',1))+
 disc(true)+disc(false)+badge(88,300,'LINK','#923321')+badge(300,300,'SUMMIT','#005452')+'</svg>'
