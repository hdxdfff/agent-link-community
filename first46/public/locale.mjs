// Localize interface labels only. Claims, inputs and signed bytes never pass here.
const english=document.documentElement.lang==='en'
export const phrase=(zh,en)=>english?en:zh
