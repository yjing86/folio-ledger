function showPage() {
  dismissUndo()
  if (dialog.open) dialog.close()
  planView.close()
  pointsView.close()
  const oldTab=document.querySelector('.pages [aria-current=page]')
  const pages = {'#home':'home','#ledger':'ledger','#assets':'assets','#rewards':'rewards','#checks':'checks','#investments':'investments','#cards':'wallet','#plan':'plan','#points':'points'}
  const current = pages[location.hash] ? location.hash : '#home'
  for (const link of document.querySelectorAll('.pages a')) {
    const active = link.hash === current
    document.getElementById(pages[link.hash]).hidden = !active
    link.setAttribute('aria-current',active ? 'page' : 'false')
    if (active) document.title = link.dataset.title + ' · Folio'
  }
  const activeTab=document.querySelector('.pages [aria-current=page]')
  if(oldTab&&activeTab!==oldTab&&!reduced.matches){
    const a=oldTab.getBoundingClientRect(),b=activeTab.getBoundingClientRect()
    activeTab.querySelector('svg')?.animate([{transform:'scale(.86)'},{transform:'scale(1.07)'},{transform:'none'}],{duration:240})
    if(Math.abs(a.top-b.top)<3&&b.width)activeTab.animate([{transform:'translateX('+(a.left-b.left)+'px) scaleX('+(a.width/b.width)+')'},{transform:'none'}],{duration:250,easing:easeOut,pseudoElement:'::before'})
  }
  window.scrollTo(0,0)
  requestAnimationFrame(()=>window.scrollTo(0,0))

  if (current === '#plan') planView.show()
  if (current === '#points') pointsView.show()
  finance.show(current)
  enterPage(pages[current])
}
/* @include features/ledger/ledger.js */
window.addEventListener('hashchange', showPage)
showPage()
