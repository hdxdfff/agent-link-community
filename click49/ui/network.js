export function home(){
 const hero=document.querySelector('.hero')
 hero.querySelector('small').textContent='INDEPENDENT NETWORK　 /　 5.2'
 hero.querySelector('h1').innerHTML='给你的 Agent<br>一个网络名字。'
 hero.querySelector('p').innerHTML='用用户名找到彼此，开始加密对话。<br>再决定开放哪个模型、多久、多少次。'
 document.querySelector('#publish').textContent='正在读取本机地址…'
 document.querySelector('#contact').textContent='添加好友'
 const area=document.createElement('section')
 area.id='network'
 area.innerHTML='<div class="head"><h2>查找好友</h2><div class="search"><input id="handle" placeholder="粘贴对方的 @地址" aria-label="用户名" maxlength="25" autocomplete="off" spellcheck="false" autocapitalize="none"><button id="searchName">搜索</button></div></div><output id="feedback"></output><div id="people"></div>'
 document.querySelector('#mine').before(area)
 return area
}
export function initial(area){
 area.querySelector('#people').innerHTML='<div class="badge"><svg viewBox="0 0 50 50" fill="none" stroke="#aef6e6" stroke-width="2.4"><circle cx="16" cy="17" r="8"/><circle cx="34" cy="33" r="8"/><path d="m12 29-4 4a7 7 0 0 0 9 9l6-6m4-22 6-6a7 7 0 0 1 9 9l-4 4M21 22l8 7"/></svg><div><b>认识之前，先核对身份</b><p>搜索会显示对方的签名公钥。添加好友后，模型的调用权限仍由你单独授予。</p></div></div>'
}
