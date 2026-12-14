const sectionsByHash={'#today':'today','#home':'home','#ledger':'ledger','#assets':'assets','#health':'health','#career':'career','#mail':'mail',
  '#rewards':'rewards','#checks':'checks','#investments':'investments','#cards':'wallet','#plan':'plan','#points':'points'}
// Measure the real header after font, zoom, reminder count and orientation changes.
function pinNavigation(){
  const bar=document.getElementById('appnav'),row=bar.querySelector('.pages')
  const style=document.documentElement.style
  const measure=()=>{
    const fold=Math.max(0,row.offsetTop-9)
    style.setProperty('--fl-fold',fold+'px')
    style.setProperty('--fl-bar',bar.offsetHeight-fold+'px')
  }
  const observer=new ResizeObserver(measure)
  observer.observe(bar)
  observer.observe(row)
  measure()
  const pin=()=>bar.classList.toggle('fl-pinned',window.scrollY>20)
  window.addEventListener('scroll',pin,{passive:true})
  pin()
}
pinNavigation()
if(!bookStore.available||location.protocol==='file:'){
  const note=document.createElement('aside')
  note.setAttribute('role','status')
  note.className='fl-panel ob-note'
  note.textContent=bookStore.available?'离线文件与本机服务的浏览器记录分开保存。切换入口前请先从「今日」导出迁移包。':bookStore.unavailable
  document.getElementById('appnav').after(note)
}
function focusPageContent(){
  if(document.querySelector('dialog[open]'))return
  const page=Object.values(sectionsByHash).map(id=>document.getElementById(id)).find(el=>!el.hidden)
  if(!page)return
  const start=Array.from(page.querySelectorAll('h1')).find(el=>el.getClientRects().length)||page
  if(!start.hasAttribute('tabindex'))start.tabIndex=-1
  if(start===page&&!page.hasAttribute('aria-label'))page.setAttribute('aria-label',document.title)
  start.focus({preventScroll:true})
}
document.getElementById('ob-skip').onclick=()=>{
  window.scrollTo(0,0)
  focusPageContent()
}
function showPage(){
  dismissUndo()
  if(dialog.open)dialog.close()
  planView.close()
  pointsView.close()
  folioCommands.close()
  const current=location.hash==='#mail/calendar'?'#mail':location.hash.startsWith('#health/')?'#health':sectionsByHash[location.hash]?location.hash:'#today'
  const money=document.getElementById('money-nav')
  const financial=[...money.children].some(link=>link.hash===current)
  money.hidden=!financial
  for(const [hash,id] of Object.entries(sectionsByHash))document.getElementById(id).hidden=hash!==current
  for(const group of [document.querySelector('#appnav .pages'),money]){
    const old=group.querySelector('[aria-current=page]')
    const section=financial&&group!==money?'#home':current
    for(const link of group.children){
      const active=link.hash===section
      link.setAttribute('aria-current',active?'page':'false')
      if(active){
        document.title=link.dataset.title+' · Orbit'
        if(group===money&&financial)money.scrollLeft=link.offsetLeft-(money.clientWidth-link.offsetWidth)/2
        if(old!==link)motion(link.querySelector('svg'),[{transform:'translateY(2px) scale(.85)'},{transform:'translateY(-1px) scale(1.08)'},{transform:'none'}],260)
      }
    }
  }
  window.scrollTo(0,0)
  requestAnimationFrame(()=>window.scrollTo(0,0))
  if(current==='#plan')planView.show()
  if(current==='#points')pointsView.show()
  if(current==='#health')healthView.show(location.hash.split('/')[1])
  else healthView.hide()
  if(current==='#mail')mailView.show(location.hash==='#mail/calendar')
  else mailView.hide()
  if(current==='#career')careerView.show()
  else careerView.hide()
  mailView.related(current)
  finance.show(current)
  if(current==='#today')portal.show()
  else portal.hide()
  enterPage(sectionsByHash[current])
  // Native fragment navigation targets divs, which otherwise drop keyboard focus.
  if(keyboardRoute&&(document.activeElement===document.body||document.activeElement.closest('#appnav,#money-nav')))focusPageContent()
  keyboardRoute=false
}
/* @include features/ledger/ledger.js */
/* @include features/portal/today.js */
let keyboardRoute=false
window.addEventListener('click',event=>{
  const link=event.target.closest?.('a[href^="#"]')
  keyboardRoute=!!link&&event.detail===0&&link.hash!==location.hash
},true)
window.addEventListener('hashchange',showPage)
showPage()
