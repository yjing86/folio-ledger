// 所有动效都由操作触发，图表只在进入视区后绘制一次。
const easeOut = 'cubic-bezier(.18,.8,.24,1)'
const playing = new WeakMap()
function motion(element, frames, duration = 240, delay = 0) {
  if (!element?.animate || reduced.matches || document.hidden) return
  playing.get(element)?.cancel()
  const animation = element.animate(frames,{duration,delay,easing:easeOut,fill:'backwards'})
  playing.set(element,animation)
  return animation
}
function reveal(elements, step = 22, distance = 8) {
  if (reduced.matches) return
  const visible = []
  for (const el of elements) {
    if (el.hidden) continue
    const rect = el.getBoundingClientRect()
    if (rect.top >= innerHeight || rect.bottom <= 0 || !rect.width) continue
    visible.push(el)
  }
  visible.forEach((el,i)=>{
    motion(el,[{opacity:.18,translate:'0 '+Math.min(distance,9)+'px'},{opacity:1,translate:'0 0'}],
      255,Math.min(i*Math.min(step,24),96))
  })
}

// 选中块根据实际按钮坐标移动。滚动、字体加载和窗口缩放只重排，不重复播放。
function slideSelection(container, animate = true) {
  const selected = container?.querySelector(':scope > button[aria-pressed=true]')
  if (!selected?.offsetWidth) return
  let slider = container.querySelector('.slider')
  const previous = slider?.getBoundingClientRect()
  if (!slider) {
    slider = document.createElement('i')
    slider.className = 'slider'
    slider.setAttribute('aria-hidden','true')
    container.append(slider)
  }
  playing.get(slider)?.cancel()
  slider.style.left = selected.offsetLeft+'px'
  slider.style.top = selected.offsetTop+'px'
  slider.style.width = selected.offsetWidth+'px'
  slider.style.height = selected.offsetHeight+'px'
  if (!animate || !previous?.width || reduced.matches) return
  const next = slider.getBoundingClientRect()
  const dx = previous.left-next.left
  const dy = previous.top-next.top
  if (next.width && (dx || dy || previous.width !== next.width)) {
    if(Math.abs(dy)>next.height/2){
      motion(slider,[{opacity:.3},{opacity:1}],150)
    } else {
      motion(slider,[{transform:'translateX('+dx+'px) scaleX('+previous.width/next.width+')'},{transform:'none'}],240)
    }
  }
}
const sliderContainers = document.querySelectorAll('#wallet nav,#mode')
const alignSliders = () => sliderContainers.forEach(el => slideSelection(el,false))
const sliderObserver = new ResizeObserver(alignSliders)
sliderContainers.forEach(el => sliderObserver.observe(el))
document.fonts.ready.then(alignSliders)

function chartEntrance(target) {
  target.querySelectorAll('.mark rect:not(.hit)').forEach((bar,i)=>{
    motion(bar,[{transform:'scaleY(0)'},{transform:'scaleY(1)'}],360,Math.min(130,Math.floor(i/2)*17))
  })
  const curve = target.querySelector('polyline')
  if (!curve?.isConnected || !curve.getClientRects().length) return
  const length = curve.getTotalLength()
  if(!length)return
  motion(curve,[{strokeDasharray:length,strokeDashoffset:length},{strokeDasharray:length,strokeDashoffset:0}],510)
  motion(target.querySelector('polygon'),[{opacity:0},{opacity:1}],310,110)
  target.querySelectorAll('circle').forEach((dot,i)=>{
    motion(dot,[{opacity:0},{opacity:1}],180,Math.min(305,i*25))
  })
}
function enterPage(id) {
  const page = document.getElementById(id)
  chartObserver.disconnect()
  if (!page) return
  slideSelection(document.querySelector('#mode'),false)
  if (id === 'wallet') {
    slideSelection(page.querySelector('nav'),false)
    if (gallery.hidden) reveal(cards)
    else launchFan()
  } else if (id === 'checks') {
    reveal(checklist.children)
  } else if (id === 'ledger') {
    reveal(page.querySelectorAll('.ld-summary,.ld-board'))
  } else if (id === 'points') {
    reveal(page.querySelectorAll('.ptPass'))
  } else if (id !== 'plan') {
    reveal(page.querySelectorAll('.box,.fn-quick,#bonus-match'))
  }
  if (reduced.matches) return
  page.querySelectorAll('.plot,.trend,#bars,.rewardWheel').forEach(el=>chartObserver.observe(el))
}
function switchAppearance(next,button) {
  if (next===preference) return
  preference = next
  try { bookStore.setItem('finance-mode',preference) } catch {}
  applyMode()
  slideSelection(button?.parentElement)
}

let originTile
function dialogTransform() {
  if (!originTile?.isConnected) return 'scale(.97)'
  const from = originTile.getBoundingClientRect()
  const to = dialog.getBoundingClientRect()
  if (!from.width || !to.width) return 'scale(.97)'
  const dx = from.left+from.width/2-to.left-to.width/2
  const dy = from.top+from.height/2-to.top-to.height/2
  return 'translate('+dx*.26+'px,'+dy*.26+'px) scale(.9)'
}
function closeCard() {
  if (!dialog.open || dialog.classList.contains('leaving')) return
  const current = getComputedStyle(dialog)
  const from = {opacity:current.opacity,transform:current.transform}
  const effect = motion(dialog,[from,{opacity:0,transform:dialogTransform()}],170)
  if (!effect) return dialog.close()
  dialog.classList.add('leaving')
  const finish = () => {
    dialog.classList.remove('leaving')
    dialog.close()
  }
  effect.finished.then(finish,finish)
}
reduced.addEventListener('change',()=>{
  if (!reduced.matches) return
  chartObserver.disconnect()
  for(const a of document.getAnimations()) {
    if (playing.get(a.effect?.target)===a) a.cancel()
  }
})

function svgNode(tag,attributes) {
  const el = document.createElementNS('http://www.w3.org/2000/svg',tag)
  for (const [key,value] of Object.entries(attributes)) el.setAttribute(key,value)
  return el
}

function addTrend(box,rows,key) {
  if (rows.length < 2) return
  const values = rows.map(row=>row[key])
  const min = Math.min(...values)
  const range = Math.max(...values)-min
  const points = values.map((value,i)=>[4+232*i/(values.length-1),range?38-32*(value-min)/range:22])
  const chart = svgNode('svg',{viewBox:'0 0 240 44',class:'trend','aria-hidden':true})
  chart.append(svgNode('polyline',{points:points.join(' '),fill:'none',stroke:'currentColor','stroke-width':2,'stroke-linejoin':'round','stroke-linecap':'round'}))
  points.forEach(([cx,cy],index)=>{
    chart.append(svgNode('circle',{class:'sparkDot',cx,cy,r:3.5,'data-year':rows[index].年度,fill:'currentColor'}))
  })
  chart.querySelector('circle:last-child').classList.add('selected-year')
  box.append(chart)
}

function buildRewardDial(rows) {
  const confirmedRows = rows.filter(row=>row.dataset.confirmed==='true' && Number(row.dataset.amount)>0)
  const total = confirmedRows.reduce((sum,row)=>sum+Number(row.dataset.amount),0)
  if (!total) return
  const list = rows[0].parentElement
  const group = document.createElement('div')
  group.className = 'rewardLayout'
  const panel = document.createElement('div')
  panel.className = 'box wheelPanel'
  const chart = svgNode('svg',{viewBox:'0 0 280 280',class:'rewardWheel','aria-hidden':true})
  const label = document.createElement('div')
  label.className = 'wheelLabel'
  const bank = document.createElement('small')
  const amount = document.createElement('strong')
  const fraction = document.createElement('small')
  label.append(bank,amount,fraction)
  panel.append(chart,label)
  list.before(group)
  group.append(panel,list)
  const rings = []
  let selected, pinned = -1
  function emphasize(index) {
    if (index===selected) return
    selected = index
    const row = confirmedRows[index]
    const value = row ? Number(row.dataset.amount) : total
    bank.textContent = row ? row.querySelector('strong').textContent : '已到账合计'
    amount.textContent = '$'+value.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
    fraction.textContent = row ? '占比 '+(value/total*100).toFixed(1)+'%' : confirmedRows.length+' 笔奖励'
    rings.forEach((ring,i)=>{
      ring.classList.toggle('lit',i===index)
      ring.classList.toggle('dim',index>=0 && i!==index)
      confirmedRows[i].classList.toggle('emphasized',i===index)
    })
    motion(label,[{opacity:.4,translate:'0 3px'},{opacity:1,translate:'0 0'}],170)
  }
  function pin(i){
    pinned=pinned===i?-1:i
    confirmedRows.forEach((row,index)=>row.setAttribute('aria-pressed',String(index===pinned)))
    emphasize(pinned)
  }
  let start = 0
  const colors = ['var(--accent)','var(--violet)','var(--green)','var(--amber)','var(--red)']
  confirmedRows.forEach((row,i)=>{
    const share = Number(row.dataset.amount)/total*100
    const gap = confirmedRows.length>1?Math.min(.72,share*.1):0
    const ring = svgNode('circle',{cx:140,cy:140,r:116,pathLength:100,fill:'none',
      stroke:colors[i%colors.length],'stroke-width':25,'stroke-dasharray':(share-gap)+' 100',
      'stroke-dashoffset':-start,transform:'rotate(-90 140 140)'})
    start += share
    chart.append(ring)
    rings.push(ring)
    row.style.setProperty('--bank-color',colors[i%colors.length])
    row.tabIndex = 0
    row.setAttribute('role','button')
    row.setAttribute('aria-label',row.textContent.trim()+' · 占比 '+share.toFixed(1)+'%')
    row.onfocus = row.onpointerenter = ring.onpointerenter = () => emphasize(i)
    row.onblur = row.onpointerleave = ring.onpointerleave = () => emphasize(pinned)
    row.onclick = ring.onclick = () => pin(i)
    row.onkeydown = e => {
      if(e.key==='Enter'||e.key===' '){e.preventDefault();pin(i)}
      if(e.key==='Escape')pin(-1)
    }
  })
  pin(-1)
}

function confirmPulse(input) {
  if (reduced.matches) return
  const tint=getComputedStyle(input).accentColor
  if(tint==='auto')return
  const title=input.closest('label')?.querySelector('b')
  if(title)motion(title,[{color:tint},{color:getComputedStyle(title).color}],290)
}

const chartObserver = new IntersectionObserver(entries=>{
  for (const entry of entries) {
    if (!entry.isIntersecting) continue
    chartObserver.unobserve(entry.target)
    if (reduced.matches) continue
    const target = entry.target
    if (!target.isConnected || !target.getClientRects().length) continue
    if (target.classList.contains('rewardWheel')) {
      motion(target,[{scale:.94,opacity:.3},{scale:1,opacity:1}],340)
    } else if (target.id==='bars') {
      target.querySelectorAll('i').forEach((bar,i)=>{
        motion(bar,[{transform:'scaleX(0)'},{transform:'scaleX(1)'}],340,Math.min(120,i*20))
      })
    } else chartEntrance(target)
  }
},{threshold:.12})
