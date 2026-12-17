  // Monthly totals exclude annual-only rows. Never draw empty months as zero.
  let trendMetric='expense'
  const trendLabels={expense:'支出',income:'收入',net:'结余'}
  function monthlyWindows(period){
    const keys=Array.from({length:12},(_,i)=>offsetMonth(period,i-11))
    const aggregate=new Map(keys.map(k=>[k,[]]))
    const cutoff=today()
    const gaps=new Set(missing.filter(r=>r.日期.length===10&&r.日期<=cutoff).map(r=>r.日期.slice(0,7)))
    for(const r of report){
      if(r.日期.length!==10||r.日期>cutoff||bucket(r)==='transfer')continue
      aggregate.get(r.日期.slice(0,7))?.push(r)
    }
    return keys.map(key=>({key,items:aggregate.get(key),incomplete:gaps.has(key)}))
  }
  function rollingMonths(period){
    return monthlyWindows(period).map(({key,items,incomplete})=>{
      const valid=items.length>0&&!incomplete
      const totals=flow(items)
      return {key,valid,incomplete,...totals}
    })
  }
  // Use up to twelve consecutive completed months. Never fill a gap with zero
  // or silently borrow a more distant month to make the window look complete.
  function budgetMonths(year,month,combined,currency){
    if(!/^\d{4}$/.test(year))return []
    const end=month?year+'-'+month:(Number(year)+1)+'-01'
    const last=offsetMonth(end<firstMonth()?end:firstMonth(),-1)
    const periods=[]
    for(const {key,items,incomplete} of monthlyWindows(last).reverse()){
      if(incomplete||combined&&currency!=='CNY'&&key<'2026-01')break
      const rows=items.filter(row=>['income','expense'].includes(bucket(row)))
      if(!rows.length)break
      periods.unshift({key,rows})
    }
    return periods
  }
  function yearTrend(history){
    const tabs='<div class="mr-tabs" role="group" aria-label="趋势指标">'+
      Object.entries(trendLabels).map(([k,name])=>'<button data-trend="'+k+'" aria-pressed="'+(trendMetric===k)+'">'+name+'</button>').join('')+'</div>'
    const amounts=history.filter(r=>r.valid).map(r=>r[trendMetric])
    if(!amounts.length)return section('近 12 个月',tabs,empty('暂无完整的月度数据'),'mr-trend')
    const low=Math.min(0,...amounts),high=amounts.some(Boolean)?Math.max(0,...amounts):200,span=Math.max(1,high-low)
    const zero=(high-low?high/span:1)*100
    const scale=n=>Math.abs(n)>=1000000?+(n/1000000).toFixed(1)+'万':Math.round(n/100).toLocaleString('en-US')
    const bars=history.map(({key,valid,incomplete,...row})=>{
      const value=row[trendMetric],partial=key===firstMonth()
      const length=valid?Math.abs(value)*100/span:0
      const top=value>0?zero-length:zero
      const note=key.replace('-',' 年 ')+' 月'+(partial?'至今':'')+' · '+
        (valid?trendLabels[trendMetric]+' '+cash(value):incomplete?'缺少汇率':'暂无数据')
      const color=trendMetric==='income'?'var(--fn-teal)':trendMetric==='net'?(value<0?'var(--red)':'var(--fn-teal)'):'var(--fn-blue)'
      return '<button class="mt-bar" data-month-key="'+key+'" aria-label="'+note+'" '+
        (!valid?'aria-disabled="true" ':'')+(partial?'data-partial ':'')+'><span>'+
        (valid?'<i style="--bar:'+color+';top:'+top+'%;height:'+length+'%"></i>':'<em>—</em>')+
        '</span><small>'+Number(key.slice(5))+'<span>月</span></small></button>'
    }).join('')
    const axis=[high,Math.round((high+low)/2),low]
    const plot='<div class="mt-plot" style="--zero:'+zero+'%"><div class="mt-axis">'+
      axis.map(v=>'<span>'+scale(v)+'</span>').join('')+'</div><div class="mt-series">'+bars+'</div></div>'
    const recent=history.filter(r=>r.valid&&r.key!==firstMonth())
    const total=sum(recent,r=>r[trendMetric])
    const average=recent.length?'完整月均值 '+cash(Math.sign(total)*Math.round(Math.abs(total)/recent.length)):''
    const note=[average,history.at(-1).key===firstMonth()?'斜纹为当月至今':''].filter(Boolean).join(' · ')
    return section('近 12 个月',tabs,'<div id="mt-value" aria-live="polite"></div>'+plot+
      '<div class="mt-note">'+note+'</div>','mr-trend')
  }
  function bindYearTrend(root,history){
    const buttons=[...root.querySelectorAll('.mt-bar')]
    for(const b of buttons){
      b.onpointerenter=b.onfocus=()=>{
        for(const item of buttons)item.classList.toggle('mt-lit',item===b)
        el('mt-value').textContent=b.getAttribute('aria-label')
      }
      if(!b.hasAttribute('aria-disabled'))b.onclick=()=>{
        openMonth(b.dataset.monthKey)
        window.scrollTo({top:0,behavior:reduced.matches?'instant':'smooth'})
      }
    }
    buttons.at(-1)?.onfocus()
    for(const b of root.querySelectorAll('[data-trend]'))b.onclick=()=>{
      if(trendMetric===b.dataset.trend)return
      trendMetric=b.dataset.trend
      root.querySelector('.mr-trend').outerHTML=yearTrend(history)
      bindYearTrend(root,history)
      root.querySelector('[data-trend="'+trendMetric+'"]').focus({preventScroll:true})
    }
  }
