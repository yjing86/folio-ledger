const graphData=new Map()
const palette=['#4977e4','#17ac99','#8568d4','#f4a14c','#4aa7dc','#da6e86','#60b57d','#70849c']
function chart(id,data,label,daily=false,inspect){
  if(!data.length)return ''
  const start=data[0],last=data.at(-1)
  const values=data.map(p=>p.value).filter(Number.isFinite)
  if(!values.length)return '<div class="as-empty">缺少汇率，暂时无法计算完整走势。</div>'
  const bottom=Math.min(...values),high=Math.max(1,...values)
  const low=inspect&&bottom>0&&bottom<high?Math.max(0,bottom-(high-bottom)*.15):Math.min(0,bottom)
  const scale=daily&&high>20*Math.max(1,bottom)&&low>=0
  const f=n=>scale?Math.log1p(n):n
  const days=Math.max(1,assetSpan(start.date,last.date))
  const points=data.map(p=>({...p,x:6+488*assetSpan(start.date,p.date)/days,
    y:p.value===null?null:8+80*(f(high)-f(p.value))/(f(high)-f(low))}))
  graphData.set(id,{points,daily,inspect})
  const groups=[]
  let run
  for(const p of points){
    if(p.y===null){run=null;continue}
    if(!run){run=[];groups.push(run)}
    run.push(p)
  }
  const paths=groups.map(series=>{
    const path=series.map((p,i)=>(i?daily?'L':'H':'M')+p.x.toFixed(2)+(i&&!daily?'V':' ')+p.y.toFixed(2)).join(' ')
    if(series.length===1)return `<circle cx="${series[0].x}" cy="${series[0].y}" r="2.2" fill="currentColor"/>`
    return `<path d="${path} V96 H${series[0].x} Z" fill="url(#as-fill-${id})"/>
      <path d="${path}" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`
  }).join('')
  const markers=points.filter(p=>p.events?.length&&p.y!==null)
  const dots=markers.map(p=>`<circle cx="${p.x}" cy="${p.y}" r="3" stroke="currentColor" fill="var(--as-pin,#fff)" stroke-width="1.6"/>`).join('')
  const stamp=p=>p.date.replaceAll('-','.')
  return `<div class="as-chart" data-chart="${id}">
    <div class="as-leg"><span>${label}${scale?' · 对数刻度':''}</span><output></output></div>
    <svg viewBox="0 0 500 98" preserveAspectRatio="none" role="img" aria-label="${label}，${stamp(start)} 至 ${stamp(last)}">
      <defs><linearGradient id="as-fill-${id}" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".28"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      ${[8,48,88].map(y=>`<path d="M6 ${y}H494" stroke="currentColor" stroke-opacity=".18" stroke-dasharray="3 5"/>`).join('')}
      ${paths}${dots}
      <g><path d="M0 -96v190" stroke="currentColor" stroke-opacity=".34"/><circle r="4" fill="currentColor" stroke="var(--as-pin,#fff)" stroke-width="1.8"/></g>
    </svg>
    <input type="range" min="0" max="${points.length-1}" value="${points.length-1}" aria-label="${label}，左右键查看历史">
    <div class="as-ticks"><span>${stamp(start)}</span>${markers.length?'<span>○ 费用或持有变化</span>':''}<span>${start===last?'':stamp(last)}</span></div>
  </div>`
}
function bindChart(parent){
  for(const el of parent.querySelectorAll('[data-chart]')){
    const {points,daily,inspect}=graphData.get(el.dataset.chart)
    const range=el.querySelector('input')
    let last=-1,locked=points.length-1
    const move=idx=>{
      if(idx===last)return
      last=idx
      const p=points[idx]
      const value=p.date+' · '+(p.value===null?'缺汇率':daily?dayCost(p.value):money(p.value))
      el.querySelector('output').textContent=inspect?p.date:value
      range.value=idx
      range.setAttribute('aria-valuetext',value)
      const pin=el.querySelector('g')
      pin.setAttribute('transform',`translate(${p.x},${p.y??48})`)
      pin.querySelector('circle').style.display=p.y===null?'none':''
      if(inspect)inspect(p,el)
    }
    range.oninput=()=>move(locked=+range.value)
    const seek=e=>{
      const rect=range.getBoundingClientRect()
      const x=(e.clientX-rect.left)/rect.width*500
      let best=0
      for(let n=1;n<points.length;n++)if(Math.abs(points[n].x-x)<Math.abs(points[best].x-x))best=n
      if(e.buttons||e.type==='pointerdown')locked=best
      move(best)
    }
    range.onpointermove=seek
    range.onpointerdown=e=>{e.preventDefault();range.focus({preventScroll:true});seek(e)}
    range.onpointerleave=()=>move(locked)
    move(locked)
  }
}
const spans={'30':'30 天','90':'90 天','365':'1 年','0':'全部'}
let span=viewPrefs.pick('assets.days',Object.keys(spans),'90')
let metric=viewPrefs.pick('assets.metric',['daily','net'],'daily')
function metricSwitch(){
  return `<div class="as-metric-head"><div role="group" aria-label="设备趋势指标">
    <button data-metric="daily" aria-pressed="${metric==='daily'}">日均持有成本</button>
    <button data-metric="net" aria-pressed="${metric==='net'}">累计净投入</button></div>
    ${metric==='daily'?`<select id="as-span" aria-label="设备趋势时段">${['30','90','365','0'].map(v=>opt(v,spans[v],span)).join('')}</select>`:''}
  </div>`
}
const signedDay=n=>Math.abs(n)<.5?'持平':(n>0?'+':'−')+dayCost(Math.abs(n))
function holdingRows(items,date){
  const ranked=items.map(item=>({a:item.a,value:assetHolding(item,date)}))
    .filter(r=>Number.isFinite(r.value)&&r.value>0).sort((a,b)=>b.value-a.value)
  if(!ranked.length)return '<span class="as-none">这天没有可列出的持有成本</span>'
  return ranked.slice(0,4).map(({a,value})=>
    `<button type="button" data-as="detail" data-device="${a.id}" title="${esc(a.name)}" aria-haspopup="dialog">
      <span>${esc(productName(a.name)[0])}</span><b>${dayCost(value)}</b>
      <i><em style="width:${Math.max(1,100*value/ranked[0].value)}%"></em></i></button>`
  ).join('')
}
function holdingSummary(shown,day){
  const data=assetDailyTimeline(shown,day,+span)
  if(!data.length)return ''
  const first=shown.map(i=>i.a.date).sort()[0]
  const last=data.at(-1)
  const display=p=>p.missing?(p.owned>p.missing?dayCost(p.subtotal):'—'):dayCost(p.value)
  function compare(p){
    if(p.missing)return `已折算 ${p.owned-p.missing} / ${p.owned} 件`
    const prior=assetDate(p.date,-30)
    if(prior<first)return '自 '+first+' 起'
    const base=assetDailyAt(shown,prior)
    return base.missing?'30 天前汇率待补':'较 30 天前 '+signedDay(p.value-base.value)
  }
  function reason(p){
    if(p.missing)return `${p.missing} 件缺少汇率，折线暂时断开`
    const prev=assetDailyAt(shown,assetDate(p.date,-1))
    const change=prev.missing||p.date<=first?'':`较前一天 ${signedDay(p.value-prev.value)}`
    if(p.events.length){
      const [{name,id,label}]=p.events
      const note=p.events.length>1?' 等 '+p.events.length+' 项':''
      return `<button data-as="detail" data-device="${id}" title="${esc(name)}">${label} · ${esc(productName(name)[0])}${note} ↗</button><span>${change}</span>`
    }
    return p.owned&&change?`<span>持有时间增加，成本摊薄</span><span>${change}</span>`:''
  }
  const inspect=(p,el)=>{
    const root=el.closest('.as-stats')
    root.querySelector('.as-cost-now b').textContent=display(p)
    root.querySelector('.as-cost-now span').textContent=compare(p)
    root.querySelector('.as-cost-reason').innerHTML=reason(p)
    root.querySelector('.as-leaders small').textContent=p.date===day?'今天':p.date
    root.querySelector('.as-rank').innerHTML=holdingRows(shown,p.date)
  }
  const usable=data.map(p=>p.value).filter(Number.isFinite)
  const min=Math.min(...usable),max=Math.max(...usable)
  const windowLabel=usable.length&&Math.round(min)!==Math.round(max)?
    '区间 '+dayCost(min)+' – '+dayCost(max):'持有成本分摊'
  const graph=chart('all',data,windowLabel,true,inspect)
  return `<div class="as-stats">
    <section class="as-hero">
      ${metricSwitch()}
      <div class="as-cost-now"><b>${display(last)}</b><small>/ 天</small><span>${compare(last)}</span></div>
      ${graph}
      <div class="as-cost-reason">${reason(last)}</div>
    </section>
    <section class="as-leaders as-categories">
      <div><h2>日均成本最高的设备</h2><small>今天</small></div>
      <div class="as-rank">${holdingRows(shown,day)}</div>
    </section>
  </div>`
}
function bindSummary(){
  const box=$('summary')
  bindChart(box)
  const picker=$('span')
  if(picker)picker.onchange=()=>{
    span=picker.value
    viewPrefs.save('assets.days',span)
    drawSummary()
    $('span')?.focus({preventScroll:true})
  }
}
function drawSummary(){
  graphData.delete('all')
  $('summary').innerHTML=summary(seenList)
  bindSummary()
}
function summary(shown){
  if(!shown.length)return ''
  const total=assetTotals(shown)
  const distribution=new Map()
  for(const i of shown)if(!i.missing&&i.days){
    const key=i.a.category
    distribution.set(key,(distribution.get(key)||0)+i.invested)
  }
  const ordered=[...distribution].sort((a,b)=>b[1]-a[1])
  let offset=0
  const mix=ordered.map(([key,value],idx)=>{
    const share=value/(total.invested||1)*100
    const color=palette[idx%palette.length]
    const start=offset
    offset+=share
    return {key,share,color,value,stop:`${color} ${start}% ${offset}%`}
  })
  const warnings=[
    total.missing&&(metric==='daily'?'部分历史金额缺汇率，未用 0 替代':`${total.missing} 件缺汇率，未计入汇总`),
    total.estimated&&`${total.estimated} 件早期设备按当日参考价估算`,
    store.error()
  ].filter(Boolean)
  const warn=warnings.length?`<p class="as-warn">${esc(warnings.join(' · '))}</p>`:''
  if(metric==='daily')return holdingSummary(shown,today())+warn
  const line=total.priced?chart('all',assetTimeline(shown,today()),'累计净投入'):''
  return `<div class="as-stats">
    <section class="as-hero">
      ${metricSwitch()}
      <div class="as-metrics">
        <div><span>净投入</span><strong>${total.priced?money(total.cost):'—'}</strong></div>
        <div><span>累计投入</span><b>${total.priced?money(total.invested):'—'}</b></div>
        <div><span>转卖回收</span><b>${total.priced?money(total.recovered):'—'}</b></div>
      </div>${line||'<div class="as-empty">暂无可折算数据</div>'}
    </section>
    <section class="as-categories">
      <button class="as-expand" data-as="breakdown" aria-expanded="${expanded}">投入分布<span class="as-band">${mix.map(p=>`<i style="width:${p.share}%;background:${p.color}"></i>`).join('')}</span>${expanded?'收起':'展开'}</button>
      <header><h2>投入分布</h2><small>${total.priced?money(total.invested):'—'} · 回收前</small></header>
      <div class="as-breakdown"><div class="as-ring" style="--mix:${mix.length&&total.invested?mix.map(p=>p.stop).join(','):'var(--line),var(--line)'}">
        <span><b>${shown.length}</b><small>件设备</small></span></div>
        <div class="as-key">${mix.map(p=>`<button data-segment="${esc(p.key)}" title="${esc(p.key)} ${money(p.value)}" aria-pressed="${p.key===category}">
          <i style="background:${p.color}"></i><span>${esc(p.key)}</span><b>${p.share.toFixed(1)}%</b></button>`).join('')||'<small>暂无分类</small>'}</div>
      </div>
    </section>
  </div>${warn}`
}
function dailyChart(item){
  if(!item.days||item.missing)return ''
  const last=item.days-1
  const times=new Set([0,last])
  for(let n=1;n<=100;n++)times.add(Math.round(last*(n/100)**2))
  const milestones=item.parts.flatMap(p=>[p,...p.returns.map(r=>({date:r.row.日期}))])
  for(const p of milestones)if(p.date){
    const day=assetSpan(item.a.date,p.date)
    if(day>0&&day<=last){times.add(day-1);times.add(day)}
  }
  const data=[...times].sort((x,y)=>x-y).map(n=>{
    const date=assetDate(item.a.date,n)
    return {date,value:costAt(item,date)/(n+1)}
  })
  return chart('device',data,'日均成本走势',true)
}
