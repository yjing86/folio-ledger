const historicYears = /*history*/null
function printAnnual(records,cash,cumulative) {
const area = document.querySelector('#annual-view')
for(const item of area.querySelectorAll('.stats, .plot, .readout, #bars, #breakdown, #audit, #year-rows, #total, #year, #profit'))item.replaceChildren()
area.querySelector('.overview').hidden=!records.length
area.querySelector('.charts').hidden=!records.length

if(!records.length)return
const firstInvestment = records.findIndex(row => row.待结算 || Object.keys(row.投资||{}).length)
const invested = firstInvestment < 0 ? [] : records.slice(firstInvestment)
area.querySelector('.overview').hidden=!invested.length
const maxProfit = Math.max(...invested.map(row => Math.abs(row.投资年度)))
const format = (value,plus=true) => value == null ? '—' : (plus&&value>0?'+':'')+cash(Math.round(value*100))
const display = (row,key) => key==='支出年度'?-row[key]:row[key]
const gainFor=row=>investmentDisplay(format(row.投资年度),{pending:row.待结算,recorded:Object.keys(row.投资||{}).length>0})
const netFormat=(row,key)=>key==='投资年度'?gainFor(row).value:format(display(row,key),!['支出年度','收入年度'].includes(key))
const tone = value => value < 0 ? 'loss' : value > 0 ? 'gain' : ''
const bars = document.querySelector('#bars')
const table = area.querySelector('#year-rows')
function selectYear(row) {
  document.querySelector('#year').textContent = row.年度 + ' · 投资明细'
  const profit = document.querySelector('#profit')
  profit.textContent = netFormat(row,'投资年度')
  profit.className = tone(row.投资年度)
  const breakdown = document.querySelector('#breakdown')
  breakdown.replaceChildren()
  if(row.待结算)breakdown.textContent=Object.keys(row.投资).length?'已记收益和亏损计入结余。年末结算只补差额。':'年末填写全年净收益，结算差额只计入当年。'
  else if(!Object.keys(row.投资).length)breakdown.textContent='本年暂无投资收益或亏损记录。'
  for (const [name, value] of Object.entries(row.投资)) {
    const line = document.createElement('div')
    const amount = document.createElement('span')
    amount.className = tone(value)
    amount.textContent = format(value)
    line.append(name, amount)
    breakdown.append(line)
  }
  document.querySelector('#total').textContent = '累计投资收益　' + format(row.投资总计)
  for (const button of bars.children) button.setAttribute('aria-pressed', button.dataset.year === row.年度)
  if (profit.offsetWidth) {
    motion(profit,[{opacity:.25,transform:'translateY(8px)'},{opacity:1,transform:'none'}])
    reveal(breakdown.children,28,8)
  }
  for (const tr of table.rows) tr.classList.toggle('selected', tr.cells[0].textContent.startsWith(row.年度))
}
for (const row of invested) {
  const value = row.投资年度
  const button = document.createElement('button')
  button.dataset.year = row.年度
  button.innerHTML = '<span></span><span class="track"><i></i></span><b></b>'
  button.firstChild.textContent = row.年度
  const bar = button.querySelector('i')
  bar.className = button.lastChild.className = tone(value)
  bar.style.width = Math.abs(value) / (maxProfit||1) * 50 + '%'
  bar.style[value < 0 ? 'right' : 'left'] = '50%'
  bar.style.transformOrigin = value < 0 ? 'right' : 'left'
  button.lastChild.textContent = netFormat(row,'投资年度')
  button.onclick = () => {
    selectYear(row)
    highlightYear(row)
  }
  bars.append(button)
}
const latest = records.at(-1)
for (const [label,key] of [['普通收入','收入年度'],['净支出','支出年度'],['投资净收益','投资年度'],['年度结余','年度结余']]) {
  const box = document.createElement('div')
  box.className = 'box'
  const title = document.createElement('small')
  title.textContent = latest.年度 + ' · ' + (key==='投资年度'?gainFor(latest).label:label)
  const amount = document.createElement('b')
  amount.textContent = netFormat(latest,key)
  const flow=({收入年度:'income',支出年度:'expense',投资年度:'investment'})[key]
  box.classList.add('stat-link')
  box.setAttribute('role','button')
  box.setAttribute('aria-label',title.textContent+' '+amount.textContent+(key==='投资年度'&&latest.待结算?' 年度结算':' 查看明细'))
  box.tabIndex=0
  box.onclick=()=>flow==='investment'&&latest.待结算?finance.settle(latest.年份):finance.yearView(latest.年份,flow)
  box.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();box.click()}}

  box.append(title,amount)
  if(!(key==='投资年度'&&latest.待结算))addTrend(box, records.map(r=>({[key]:display(r,key),年度:r.年度})),key)
  area.querySelector('.stats').append(box)
}
const years = records.filter(row => row.收入年度 != null)
function drawChart(id, rows, series, step, columns) {
  const panel = area.querySelector('#'+id)
  const svg = panel.querySelector('svg')
  const readout = panel.querySelector('.readout')
  const values = rows.flatMap(row => series.map(item => item.value(row)))
  const peak=Math.max(...values.map(Math.abs),1)
  step=Math.max(.01,Math.pow(10,Math.floor(Math.log10(peak/3))))
  step*=Math.max(1,Math.ceil(peak/(4*step)))
  const low = Math.floor(Math.min(0,...values)/step)*step
  const high = Math.ceil(Math.max(0,...values)/step)*step
  const y = value => 18 + 174*(high-value)/(high-low || 1)
  if(!rows.length)return
  const width = 436/rows.length
  const x = i => 48 + width*(i+.5)
  function add(tag,attrs,parent=svg) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,value)
    parent.append(el)
    return el
  }
  for (let tick=low; tick<=high; tick+=step) {
    add('line',{x1:48,x2:484,y1:y(tick),y2:y(tick),stroke:tick===0?'var(--muted)':'var(--line)'})
    add('text',{x:40,y:y(tick)+4,'text-anchor':'end'}).textContent = tick ? Math.abs(tick)>=10000?+(tick/10000).toFixed(2)+'万':+tick.toFixed(2) : '0'
  }
  if (!columns) {
    const color = series[0].color
    const gradient = add('linearGradient',{id:'fade',x2:0,y2:1},add('defs',{}))
    add('stop',{offset:0,'stop-color':color,'stop-opacity':.28},gradient)
    add('stop',{offset:1,'stop-color':color,'stop-opacity':.01},gradient)
    const points = rows.map((row,i)=>x(i)+','+y(series[0].value(row))).join(' ')
    add('polygon',{points:points+' '+x(rows.length-1)+',192 '+x(0)+',192',fill:'url(#fade)'})
    add('polyline',{points,stroke:color,'stroke-width':3,fill:'none','stroke-linejoin':'round'})
  }
  function inspect(row) {
    const index = rows.indexOf(row)
    svg.querySelectorAll('.mark').forEach((mark,i)=>mark.classList.toggle('current',i === index))
    readout.replaceChildren(row.年度)
    for (const item of series) {
      const label = document.createElement('b')
      label.style.color = item.color
      label.textContent = item.label+' '+netFormat(row,item.key)
      readout.append(label)
    }
  }
  rows.forEach((row,i)=>{
    const group = add('g',{class:'mark',tabindex:0,role:'button','aria-label':row.年度+' '+series.map(s=>s.label+netFormat(row,s.key)).join(' ')+'，查看明细'})
    const position = x(i)
    add('rect',{class:'hit',x:position-width/2,y:0,width,height:220,rx:7,fill:'transparent'},group)
    series.forEach((item,j)=>{
      const top = y(item.value(row))
      if (columns) {
        add('rect',{x:position+(j?2:-16),y:Math.min(top,y(0)),width:Math.min(14,width/2-1),height:Math.abs(y(0)-top),rx:4,fill:item.color},group)
      } else {
        add('circle',{cx:position,cy:top,r:4.5,fill:'var(--panel)',stroke:item.color,'stroke-width':3},group)
      }
    })
    add('text',{x:position,y:214,'text-anchor':'middle'},group).textContent = row.年度.includes('以前')?'更早':row.年度
    group.onpointerenter = group.onfocus = () => highlightYear(row)
    group.onclick = () => {
      highlightYear(row)
      if(columns)finance.yearView(row.年份)
      else cumulative(row,false)
    }
    group.onkeydown = event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        group.onclick()
        return
      }
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
      event.preventDefault()
      const next = event.key === 'ArrowRight' ? group.nextElementSibling : group.previousElementSibling
      if (next?.classList.contains('mark')) next.focus()
    }
  })
  inspect(rows.at(-1))
  inspectors.push(inspect)
}
const inspectors = []
function highlightYear(row) {
  for (const inspect of inspectors) inspect(row)
  for (const dot of document.querySelectorAll('.sparkDot')) {
    dot.classList.toggle('selected-year',dot.dataset.year === row.年度)
  }
}
drawChart('cash',years,[
  {key:'收入年度',label:'普通收入',color:'var(--fn-teal)',value:r=>r.收入年度},
  {key:'支出年度',label:'净支出',color:'var(--fn-blue)',value:r=>-r.支出年度}
],100000,true)
drawChart('annual-balance',years,[{key:'资产总计',label:'累计结余',color:'var(--accent)',value:r=>r.资产总计}],150000,false)

records.forEach(row => {
  const tr = table.insertRow(0)
  const yearLabel=tr.insertCell()
  yearLabel.textContent = row.年度
  if(row.币种){
    const jump=document.createElement('button')
    jump.textContent=row.年度+' ↗'
    jump.style.color='var(--accent)'
    jump.onclick=()=>finance.yearView(row.年份)
    yearLabel.replaceChildren(jump)
  }
  for (const key of ['收入年度','支出年度','投资年度','年度结余','投资总计','资产总计']) {
    const cell = tr.insertCell()
    if(['收入年度','支出年度','投资年度','年度结余'].includes(key)){
      const btn=document.createElement('button')
      btn.className='year-jump';btn.textContent=netFormat(row,key)
      btn.setAttribute('aria-label',row.年度+' '+({收入年度:'普通收入',支出年度:'净支出',投资年度:'投资净收益',年度结余:'年度结余'})[key]+' '+btn.textContent+(key==='投资年度'&&row.待结算?' 年度结算':' 查看明细'))
      btn.onclick=()=>row.待结算&&key==='投资年度'?finance.settle(row.年份):finance.yearView(row.年份,({收入年度:'income',支出年度:'expense',投资年度:'investment'})[key])
      cell.append(btn)
      if(key==='投资年度'&&row.待结算&&Object.keys(row.投资).length){
        const note=document.createElement('small')
        note.textContent='待结算'
        cell.append(document.createElement('br'),note)
      }
      if(key==='年度结余'&&row.往来笔数){
        const transfer=document.createElement('button')
        transfer.className='reward-income'
        transfer.textContent='另有往来 '+cash(row.往来净额)
        transfer.onclick=()=>finance.yearView(row.年份,'transfer')
        cell.append(transfer)
      }
      if(key==='收入年度'&&row.奖励编号.length){
        const reward=document.createElement('button')
        reward.className='reward-income'
        reward.textContent='含银行奖励 '+cash(row.奖励小计)
        reward.setAttribute('aria-label',row.年度+' 普通收入中'+reward.textContent+'，查看 '+row.奖励编号.length+' 笔明细')
        reward.onclick=()=>finance.view({ids:new Set(row.奖励编号),base:row.币种})
        cell.append(reward)
      }
    }else{
      const btn=document.createElement('button')
      btn.className='year-jump'
      btn.textContent=format(row[key])
      const investment=key==='投资总计'
      btn.setAttribute('aria-label','截至 '+row.年度+' '+(investment?'累计投资收益':'累计结余')+' '+btn.textContent+'，查看明细')
      btn.onclick=()=>cumulative(row,investment)
      cell.append(btn)
    }
    if (key.startsWith('投资')) cell.className = tone(row[key])
  }

})
if (invested.length) selectYear(invested.at(-1))
}
