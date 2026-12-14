const graphData=new Map()
const palette=['#4977e4','#17ac99','#8568d4','#f4a14c','#4aa7dc','#da6e86','#60b57d','#70849c']
function chart(id,data,label,daily=false){
  if(!data.length)return ''
  const start=data[0],last=data.at(-1)
  const low=Math.min(0,...data.map(p=>p.value)),high=Math.max(1,...data.map(p=>p.value))
  const scale=daily&&high>20*Math.max(1,last.value)&&low>=0
  const f=n=>scale?Math.log1p(n):n
  const points=data.map(p=>({...p,x:6+488*(assetSpan(start.date,p.date)/Math.max(1,assetSpan(start.date,last.date))),y:8+80*(f(high)-f(p.value))/(f(high)-f(low))}))
  graphData.set(id,{points,label,daily})
  const end=points.at(-1)
  const path=points.map((p,i)=>(i?daily?'L':'H':'M')+p.x+(i&&!daily?'V':' ')+p.y).join(' ')
  const stamp=p=>p.date.replaceAll('-','.')
  return `<div class="as-chart" data-chart="${id}">
    <div class="as-leg"><span>${label}${scale?' · 对数刻度':''}</span><output></output></div>
    <svg viewBox="0 0 500 98" preserveAspectRatio="none" role="img" aria-label="${label}，${stamp(start)} 至 ${stamp(last)}">
      <defs><linearGradient id="as-fill-${id}" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".32"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      ${[8,48,88].map(y=>`<path d="M6 ${y}H494" stroke="currentColor" stroke-opacity=".18" stroke-dasharray="3 5"/>`).join('')}
      <path d="${path} V96 H6 Z" fill="url(#as-fill-${id})"/>
      <path d="${path}" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
      <g transform="translate(${end.x},${end.y})"><path d="M0 -96v190" stroke="currentColor" stroke-opacity=".34"/><circle r="4" fill="currentColor" stroke="var(--as-pin,#fff)" stroke-width="1.8"/></g>
    </svg>
    <input type="range" min="0" max="${points.length-1}" value="${points.length-1}" aria-label="${label}，左右键查看历史">
    <div class="as-ticks"><span>${stamp(start)}</span><span>${stamp(last)}</span></div>
  </div>`
}
function bindChart(parent){
  for(const el of parent.querySelectorAll('[data-chart]')){
    const {points,daily}=graphData.get(el.dataset.chart)
    const range=el.querySelector('input')
    const move=idx=>{
      const p=points[idx]
      const value=p.date+' · '+(daily?dayCost(p.value):money(p.value))
      el.querySelector('output').textContent=value
      range.value=idx
      range.setAttribute('aria-valuetext',value)
      el.querySelector('g').setAttribute('transform',`translate(${p.x},${p.y})`)
    }
    range.oninput=()=>move(+range.value)
    const seek=e=>{
      const rect=range.getBoundingClientRect()
      const x=(e.clientX-rect.left)/rect.width*500
      let best=0
      for(let n=1;n<points.length;n++)if(Math.abs(points[n].x-x)<Math.abs(points[best].x-x))best=n
      move(best)
    }
    range.onpointermove=seek
    range.onpointerdown=e=>{e.preventDefault();range.focus({preventScroll:true});seek(e)}
    range.onpointerleave=()=>{if(!range.matches(':focus'))move(points.length-1)}
    move(points.length-1)
  }
}
function summary(shown){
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
    total.missing&&`${total.missing} 件缺汇率，未计入汇总`,
    total.estimated&&`${total.estimated} 件早期设备按当日参考价估算`,
    store.error()
  ].filter(Boolean)
  const line=total.priced?chart('all',assetTimeline(shown,today()),'累计净投入'):''
  return `<div class="as-stats">
    <section class="as-hero">
      <div class="as-metrics">
        <div><span>净投入</span><strong>${total.priced?money(total.cost):'—'}</strong></div>
        <div><span>日均成本合计</span><b>${total.priced?dayCost(total.daily):'—'}</b></div>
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
  </div>${warnings.length?`<p class="as-warn">${esc(warnings.join(' · '))}</p>`:''}`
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
