const searchCards = document.querySelector('#searchCards')
const noCards = document.querySelector('#noCards')
const normalize = text => text.toLowerCase().replace(/[.\s·•]/g,'')
function selectCategory(selected) {
  const query = normalize(searchCards.value)
  for (const button of filters) button.setAttribute('aria-pressed', button === selected)
  const categoryBar = selected.parentElement
  if (categoryBar.scrollWidth > categoryBar.clientWidth) {
    categoryBar.scrollTo({left:selected.offsetLeft-(categoryBar.clientWidth-selected.offsetWidth)/2,behavior:reduced.matches?'instant':'smooth'})
  }
  slideSelection(document.querySelector('#wallet nav'))
  const previous = new Map()
  for (const card of cards) {
    if (!card.hidden && !reduced.matches) previous.set(card,card.getBoundingClientRect())
    playing.get(card)?.cancel()
  }
  for (const card of cards) {
    const matchesCategory = selected === filters[0] || card.dataset.kind === selected.dataset.kind
    const caption = normalize(card.querySelector('.caption').textContent)
    card.hidden = !matchesCategory || !caption.includes(query)
  }
  noCards.hidden = Boolean(document.querySelector('article:not([hidden])'))
  syncGallery()
  if (cardGrid.hidden || !cardGrid.offsetWidth) return
  const added = []
  for (const card of cards) {
    if (card.hidden || reduced.matches) continue
    const before = previous.get(card)
    if (!before) {
      added.push(card)
      continue
    }
    const after = card.getBoundingClientRect()
    const dx = before.left-after.left
    const dy = before.top-after.top
    if ((dx || dy) && after.top < innerHeight) {
      motion(card,[{transform:'translate('+dx+'px,'+dy+'px)'},{transform:'none'}],360)
    }
  }
  reveal(added,25)
}
searchCards.oninput = () => selectCategory(document.querySelector('#wallet nav [aria-pressed=true]'))
noCards.querySelector('button').onclick = () => {
  searchCards.value = ''
  filters[0].click()
}
for (const button of filters) button.onclick = () => {
  viewPrefs.save('wallet.kind',button.dataset.kind||'')
  selectCategory(button)
}
for (const card of cards) {
  const tile = card.querySelector('.tile')
  const stage = tile.querySelector('.stage')
  tile.onpointermove = event => {
    if (reduced.matches || event.pointerType !== 'mouse') return
    const rect = tile.getBoundingClientRect()
    stage.style.setProperty('--x', (event.clientX-rect.left)/rect.width*100+'%')
    stage.style.setProperty('--y', Math.min(100,(event.clientY-rect.top)/stage.clientHeight*100)+'%')
    stage.style.setProperty('--ry', ((event.clientX-rect.left)/rect.width-.5)*24+'deg')
    stage.style.setProperty('--rx', (.5-(event.clientY-rect.top)/rect.height)*20+'deg')
  }
  tile.onpointerleave = () => stage.removeAttribute('style')
  tile.onclick = () => {
    originTile = gallery.hidden ? tile : gallery.querySelector('.is-front') || tile
    stage.removeAttribute('style')
    const cover = stage.cloneNode(true)
    cover.removeAttribute('style')
    details.replaceChildren(cover,tile.querySelector('.caption').cloneNode(true),card.querySelector('template').content.cloneNode(true))
    dialog.style.setProperty('--glow',getComputedStyle(card).getPropertyValue('--glow'))
    dialog.showModal()
    dialog.scrollTop = 0
    if (!reduced.matches) {
      motion(dialog,[{opacity:.35,transform:dialogTransform()},{opacity:1,transform:'none'}],390)
      reveal(details.querySelectorAll('section'),42,12)
    }
  }
}
dialog.querySelector('.close').onclick = closeCard
dialog.onclick = event => { if (event.target === dialog) closeCard() }
dialog.oncancel = event => {
  event.preventDefault()
  closeCard()
}
const savedKind=viewPrefs.pick('wallet.kind',Array.from(filters,b=>b.dataset.kind||''),'')
selectCategory(Array.from(filters).find(b=>(b.dataset.kind||'')===savedKind)||filters[0])
