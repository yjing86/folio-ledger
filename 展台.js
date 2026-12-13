const gallery = document.querySelector('#gallery')
const orbit = gallery.querySelector('.orbit')
const strip = gallery.querySelector('.strip')
const cardGrid = document.querySelector('#wallet .grid')
const focusCard = gallery.querySelector('.focus-card')
const viewButtons = document.querySelectorAll('.views button')
let featured = cards[0]
let view = 'gallery'
try {
  if (bookStore.getItem('finance-view') === 'grid') view = 'grid'
} catch {}
let deck = []
let slots = []
let dragging = null
let preventTap = false
const cardTitle = card => Array.from(card.querySelector('.caption').children, el=>el.textContent).join(' ')
function createPreview(card, miniature) {
  const button = document.createElement('button')
  button.className = miniature ? 'thumb' : 'slot'
  const title = cardTitle(card).trim()
  button.setAttribute('aria-label',title)
  if (miniature) button.title=title
  button.append(card.querySelector('.face').cloneNode(true))
  if (!miniature) button.tabIndex = -1
  button.onclick = () => {
    if (preventTap) return
    if (card === featured) openFeatured()
    else focusOn(card)
  }
  return button
}
function openFeatured() {
  if (featured && !dialog.open) featured.querySelector('.tile').click()
}
function wrap(index) {
  return (index%deck.length+deck.length)%deck.length
}
function relativePosition(index,center) {
  const diff = wrap(index-center)
  return diff > deck.length/2 ? diff-deck.length : diff
}
function layoutDeck(delta=0) {
  if (!deck.length || gallery.hidden) return
  const width = orbit.clientWidth
  if (!width) return
  const small = width < 620
  const center = deck.indexOf(featured)
  const portrait = featured.querySelector('.portrait,.crop-tall')
  const near = small ? .46 : portrait ? .205 : .26
  const far = small ? .82 : portrait ? .376 : .414
  slots.forEach((slot,i)=>{
    const offset = relativePosition(i,center)
    const value = deck.length===2 && offset===1 && delta>0 ? delta-1 : offset+delta
    const depth = Math.abs(value)
    const side = Math.sign(value)
    const nearDepth = Math.min(1,depth)
    const farDepth = Math.max(0,depth-1)
    const distance = near*nearDepth+(far-near)*farDepth
    const limit = small ? 1 : 2
    const visible = depth <= limit+.65
    const entering = slot.dataset.offset == null
    const was = Number(slot.dataset.offset)
    const wrapped = Math.abs(was-offset)>deck.length/2
    if (wrapped || entering) slot.style.transition = 'none'
    slot.style.setProperty('--offset', Math.round(side*distance*width)+'px')
    slot.style.setProperty('--lift', (nearDepth*8+farDepth*10)+'px')
    slot.style.setProperty('--angle', side*(nearDepth*23+farDepth*8)+'deg')
    slot.style.setProperty('--tilt', side*(nearDepth*4+farDepth*3)+'deg')
    slot.style.setProperty('--size', Math.max(.52,1-.16*nearDepth-.14*farDepth))
    slot.style.zIndex = Math.round(100-10*depth)
    slot.style.opacity = visible ? Math.min(1,limit+1-depth) : 0
    slot.style.pointerEvents = visible ? 'auto' : 'none'
    slot.setAttribute('aria-hidden',!visible)
    if (offset && slot.classList.contains('is-front')) {
      slot.style.removeProperty('--tiltX')
      slot.style.removeProperty('--tiltY')
    }
    slot.classList.toggle('is-front',offset===0)
    slot.dataset.offset = offset
  })
  // 在同一帧对齐跨越首尾的卡片，避免它们飞过整个卡组。
  const reset = slots.filter(slot=>slot.style.transition==='none')
  if (reset.length) orbit.getBoundingClientRect()
  reset.forEach(slot=>{
    slot.style.removeProperty('transition')
  })
}
function focusOn(card,initial=false) {
  if (!deck.includes(card)) return
  featured = card
  const index = deck.indexOf(card)
  for (const slot of slots) playing.get(slot)?.cancel()
  const caption = card.querySelector('.caption')
  const content = focusCard.firstElementChild
  content.replaceChildren(...Array.from(caption.children,el=>el.cloneNode(true)))
  focusCard.setAttribute('aria-label','查看详情 '+cardTitle(card))
  orbit.setAttribute('aria-label',cardTitle(card)+'，左右方向键切换，回车查看详情')
  gallery.style.setProperty('--aura',getComputedStyle(card).getPropertyValue('--glow').trim() || 'var(--accent)')
  layoutDeck()
  for (const thumb of strip.children) thumb.setAttribute('aria-pressed',thumb===strip.children[index])
  const active = strip.children[index]
  const left = active.getBoundingClientRect().left-strip.getBoundingClientRect().left
  if (left<4 || left+active.offsetWidth>strip.clientWidth-4 || initial) {
    strip.scrollTo({left:strip.scrollLeft+left+(active.offsetWidth-strip.clientWidth)/2,
                    behavior:reduced.matches || initial ? 'instant' : 'smooth'})
  }
  if (!initial) motion(content,[{opacity:.35,translate:'0 5px'},{opacity:1,translate:'0 0'}],220)
}
function stepCard(by) {
  if (deck.length>1) focusOn(deck[wrap(deck.indexOf(featured)+by)])
}
function syncGallery() {
  const previous = featured
  deck = Array.from(cards).filter(card=>!card.hidden)
  gallery.hidden = view !== 'gallery' || !deck.length
  cardGrid.hidden = view !== 'grid'
  for (const button of viewButtons) button.setAttribute('aria-pressed',button.dataset.view===view)
  dragging = null
  orbit.classList.remove('dragging')
  if (gallery.hidden) return
  slots = deck.map(card=>createPreview(card,false))
  orbit.replaceChildren(...slots)
  strip.replaceChildren(...deck.map(card=>createPreview(card,true)))
  for (const step of gallery.querySelectorAll('.step')) step.hidden = deck.length<2
  strip.hidden = deck.length<2
  focusOn(deck.includes(previous) ? previous : deck[0],true)
}
for (const button of viewButtons) {
  button.onclick = () => {
    if (button.dataset.view === view) return
    view = button.dataset.view
    try { bookStore.setItem('finance-view',view) } catch {}
    syncGallery()
    if (view === 'grid') reveal(cards,30,16)
    else launchFan()
  }
}
function launchFan() {
  if (gallery.hidden) return
  layoutDeck()
  if (reduced.matches) return
  for (const slot of slots) {
    const offset = Number(slot.dataset.offset)
    if (slot.getAttribute('aria-hidden')==='true') continue
    const shift = parseFloat(slot.style.getPropertyValue('--offset'))
    motion(slot,[{opacity:.1,translate:(-shift*.23)+'px 9px',scale:.97},{opacity:1,translate:'0 0',scale:1}],365,Math.abs(offset)*22)
  }
}
focusCard.onclick = openFeatured
gallery.querySelector('.back').onclick = () => stepCard(-1)
gallery.querySelector('.forward').onclick = () => stepCard(1)
gallery.onkeydown = event => {
  if (event.key === 'Enter' && event.target === orbit) openFeatured()
  if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return
  event.preventDefault()
  if (event.key==='Home') focusOn(deck[0])
  else if (event.key==='End') focusOn(deck.at(-1))
  else stepCard(event.key==='ArrowRight'?1:-1)
  if (strip.contains(event.target)) strip.children[deck.indexOf(featured)].focus({preventScroll:true})
}
document.addEventListener('keydown',event=>{
  if (event.defaultPrevented || dialog.open || gallery.hidden || document.querySelector('#wallet').hidden) return
  if (event.target !== document.body || event.metaKey || event.ctrlKey || event.altKey) return
  if (event.key==='ArrowLeft' || event.key==='ArrowRight') stepCard(event.key==='ArrowRight'?1:-1)
})
orbit.onpointerdown = event=>{
  if (!event.isPrimary || event.button!==0) return
  preventTap = false
  if (deck.length>1) {
    for(const slot of slots) playing.get(slot)?.cancel()
    dragging = {x:event.clientX,id:event.pointerId}
  }
}
orbit.onpointermove = event=>{
  if (dragging?.id===event.pointerId) {
    const dx = event.clientX-dragging.x
    if (Math.abs(dx)>7 || preventTap) {
      preventTap = true
      if (!orbit.hasPointerCapture(event.pointerId)) orbit.setPointerCapture(event.pointerId)
      orbit.classList.add('dragging')
      if (!reduced.matches) layoutDeck(Math.max(-1,Math.min(1,dx/(orbit.clientWidth*.36))))
    }
    return
  }
  if (reduced.matches || event.pointerType!=='mouse') return
  const slot = event.target.closest('.is-front')
  if (!slot) return
  const rect = slot.getBoundingClientRect()
  const x = (event.clientX-rect.left)/rect.width
  const y = (event.clientY-rect.top)/rect.height
  slot.style.setProperty('--tiltX',(0.5-y)*12+'deg')
  slot.style.setProperty('--tiltY',(x-.5)*15+'deg')
  slot.style.setProperty('--spotX',x*100+'%')
  slot.style.setProperty('--spotY',y*100+'%')
}
orbit.onpointerout = event=>{
  const slot = event.target.closest('.slot')
  if (slot) {
    slot.style.removeProperty('--tiltX')
    slot.style.removeProperty('--tiltY')
  }
}
function releaseDeck(event) {
  if (event.pointerId!==dragging?.id) return
  const dx = event.clientX-dragging.x
  orbit.classList.remove('dragging')
  dragging = null
  if (event.type!=='pointercancel' && Math.abs(dx)>Math.min(64,orbit.clientWidth*.12)) stepCard(dx<0?1:-1)
  else layoutDeck()
  setTimeout(()=>{preventTap=false},0)
}
orbit.onpointerup = orbit.onpointercancel = releaseDeck
orbit.onlostpointercapture = () => {
  if (!dragging) return
  dragging=null
  orbit.classList.remove('dragging')
  layoutDeck()
}
orbit.onpointerleave = event=>{
  if (event.pointerId===dragging?.id && !orbit.hasPointerCapture(event.pointerId)) dragging = null
}
new ResizeObserver(()=>layoutDeck()).observe(orbit)
