export function draw(c,shape=0){
 const g=c.getContext('2d'),W=c.width,H=c.height
 const colors=shape?[0,170,257,26,210]:[170,265]
 const rings=shape?1:2
 for(let j=0;j<rings;j++){
  const hue=colors[shape||j],cx=W*(shape?.5:j?.647:.366),cy=H*(shape?.5:j?.428:.57)
  g.save();g.translate(cx,cy);g.scale(W/1500,H/860)
  const r=shape?410:285
  if(shape)g.scale(.99,.82)
  const grad=g.createRadialGradient(0,0,0,0,0,r*1.8)
  grad.addColorStop(0,'hsla('+hue+',90%,62%,.19)');grad.addColorStop(1,'hsla('+hue+',85%,62%,0)')
  g.fillStyle=grad;g.fillRect(-850,-850,1700,1700)
  g.globalCompositeOperation='lighter'
  for(let i=0;i<142;i++){
   const t=i/142,h=hue+22*Math.sin(6.28*t)
   g.beginPath()
   for(let k=0;k<=240;k++){
    const a=k*Math.PI/120
    let d=r*(1+.215*Math.cos(a*(shape||3)+6.28*t))
    let x=d*Math.cos(a)+r*.26*Math.sin(6.28*t+a),y=d*Math.sin(a)
    if(!shape){x*=1.04;y*=.8;y+=r*.27*Math.sin(2*a+6.28*t+j*2);y-=.23*x}
    else if(shape===1)y=.69*r*Math.sin(2*a+t*1.5)
    else if(shape===3)y+=r*.3*Math.sin(5*a+t*2)
    g.lineTo(x,y)
   }
   g.lineWidth=i%12===0?2.2:1;g.strokeStyle='hsla('+h+',91%,65%,'+(i%12===0?.63:.21)+')';g.stroke()
  }
  g.restore()
 }
}
