  /* @include features/reports/net-bridge.js */
  /* @include features/reports/net-panel.js */
  // An empty selection follows the ledger's current month, including at midnight.
  let reportMode='month',selectedMonth='',changeSide='expense',comparisonCount=12
  const baselineTitle=data=>data.count===1?'上月':'前 '+data.count+' 个月均值'
  function reportPage(){
    const monthly=reportMode==='month'
    for(const b of document.querySelectorAll('[data-report]')){
      b.setAttribute('aria-pressed',String(b.dataset.report===reportMode))
      b.onclick=()=>{reportMode=b.dataset.report;viewPrefs.save('report.mode',reportMode);reportPage()}
    }
    el('monthly-view').hidden=!monthly
    el('annual-view').hidden=monthly
    if(monthly)monthReport()
    else yearReport()
  }
  function openMonth(period,remember=true){
    selectedMonth=period===firstMonth()?'':period
    reportMode='month'
    if(remember){
      viewPrefs.save('report.mode',reportMode)
      viewPrefs.save('report.period',selectedMonth,firstMonth())
    }
    if(page==='#investments')reportPage()
    else location.hash='investments'
  }
  function offsetMonth(period,step){
    const [y,m]=period.split('-').map(Number)
    return new Date(Date.UTC(y,m-1+step,1)).toISOString().slice(0,7)
  }
  function monthControls(period,data){
    const controls=el('annual-switch'),y=period.slice(0,4),m=period.slice(5)
    const last=firstMonth(),oldest=yearsList().at(-1)
    const years=Array.from({length:+last.slice(0,4)-Number(oldest)+1},(_,i)=>String(+last.slice(0,4)-i))
    const count=y===last.slice(0,4)?Number(last.slice(5)):12
    const arrow=(direction,disabled)=>'<button type="button" aria-label="'+(direction<0?'上个月':'下个月')+
      '" data-step="'+direction+'" '+(disabled?'disabled':'')+'><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5"/></svg></button>'
    controls.innerHTML='<div class="mr-date">'+arrow(-1,period<=oldest+'-01')+
      '<select aria-label="月报年份">'+years.map(v=>opt(v,v+' 年',y)).join('')+'</select>'+
      '<select aria-label="月报月份">'+Array.from({length:count},(_,i)=>opt(pad(i+1),(i+1)+' 月',m)).join('')+
      '</select>'+arrow(1,period>=last)+'</div>'+
      '<button class="mr-today" '+(period===last?'disabled':'')+'>本月</button>'+unit(y)
    const [yearSelect,monthSelect,units]=controls.querySelectorAll('select')
    const change=(next,index)=>{
      openMonth(next>last?last:next)
      controls.querySelectorAll('select')[index]?.focus({preventScroll:true})
    }
    yearSelect.onchange=()=>change(yearSelect.value+'-'+m,0)
    monthSelect.onchange=()=>change(y+'-'+monthSelect.value,1)
    units.onchange=()=>{selectUnit(units.value);change(period,2)}
    controls.querySelector('.mr-today').onclick=()=>change(last,1)
    for(const button of controls.querySelectorAll('[data-step]'))button.onclick=()=>{
      const step=button.dataset.step
      openMonth(offsetMonth(period,+step))
      const next=controls.querySelector('[data-step="'+step+'"]')
      if(!next.disabled)next.focus({preventScroll:true})
    }
    el('annual-fx').innerHTML=combined?rateBar()+pendingNote(data.period):''
    bindRates(el('annual-fx'))
  }
  function monthlyKpis(data){
    const {current,prior,canCompare}=data
    const stats=[['net','结余'],['income','收入'],['expense','支出（已扣退款）']]
    return '<div class="mr-stats">'+stats.map(([key,name])=>{
      const value=current[key],diff=value-prior[key],cost=key==='expense'
      const tone=!canCompare||!diff?'':(cost?diff<0:diff>0)?'gain':'loss'
      const sub=canCompare?(diff?'比'+(data.count===1?'上月':'均值')+(diff>0?'多 ':'少 ')+cash(Math.abs(diff)):'持平'):
        cost?'已扣除退款':key==='income'?'不含资金往来':'不含年度调整'
      return '<button class="box" data-metric="'+key+'"><span>'+name+' <i>↗</i></span><b>'+cash(value)+
        '</b><small class="'+tone+'">'+sub+'</small></button>'
    }).join('')+'</div>'
  }
  function monthCurve(data){
    const {canCompare,series}=data
    const lines=canCompare?[series.current,series.prior]:[series.current]
    const points=lines.flat(),hi=points.some(Boolean)?Math.max(0,...points):400,lo=Math.min(0,...points)
    const scale=Math.max(1,hi-lo),end=Math.max(...lines.map(a=>a.length))
    const x=d=>68+480*(d-1)/Math.max(1,end-1),y=v=>16+160*(hi-v)/scale
    const label=n=>Math.abs(n)>=1000000?+(n/1000000).toFixed(1)+'万':Math.round(n/100).toLocaleString('en-US')
    const path=a=>a.map((v,i)=>(i?'L':'M')+x(i+1)+' '+y(v)).join(' ')
    const ticks=[...new Set([1,...Array.from({length:4},(_,i)=>1+Math.round((end-1)*(i+1)/4))])]
    const horizontal=Array.from({length:5},(_,i)=>{
      const level=hi-i*scale/4,top=16+40*i
      return '<path d="M68 '+top+' H548" stroke="var(--line)" stroke-dasharray="4 4"/><text x="57" y="'+(top+4)+'" text-anchor="end">'+label(level)+'</text>'
    }).join('')
    const plot='<svg class="mr-plot" viewBox="0 0 570 211" role="img" aria-label="逐日累计支出，单位 '+currency+'">'+
      '<defs><linearGradient id="mr-shade" x2="0" y2="1"><stop stop-color="var(--fn-blue)" stop-opacity=".2"/><stop offset="1" stop-color="var(--fn-blue)" stop-opacity=".01"/></linearGradient></defs>'+
      horizontal+ticks.map(d=>'<text x="'+x(d)+'" y="202" text-anchor="middle">'+d+'日</text>').join('')+
      '<path d="'+path(lines[0])+' V176 H68 Z" fill="url(#mr-shade)"/>'+
      (canCompare?'<path d="'+path(lines[1])+'" class="mr-older"/>':'')+
      '<path d="'+path(lines[0])+'" class="mr-now fn-stroke" pathLength="1"/>'+
      '<g class="mr-cursor"><line y1="10" y2="176"/><circle r="5"/></g></svg>'
    return section('累计支出','<span class="mr-key">所选月'+(canCompare?'<i></i>'+baselineTitle(data):'')+'</span>',
      '<div id="mr-read" aria-live="polite"></div><div class="mr-drawing">'+plot+
      '<input type="range" min="1" max="'+data.days+'" value="'+data.days+'" aria-label="查看逐日累计支出"></div>'+
      '<button class="fn-link" data-day-list>查看当天流水 ↗</button>','mr-curve')
  }
  function bindMonthCurve(root,data,filters){
    const graph=root.querySelector('.mr-drawing')
    if(!graph)return
    const slider=graph.querySelector('input'),dot=graph.querySelector('circle'),line=graph.querySelector('line')
    const a=data.series.current,b=data.canCompare?data.series.prior:[]
    const hi=a.some(Boolean)||b.some(Boolean)?Math.max(0,...a,...b):400,lo=Math.min(0,...a,...b)
    const end=Math.max(a.length,b.length),button=root.querySelector('[data-day-list]')
    let focusDay
    function update(day){
      if(day===focusDay)return
      focusDay=day
      slider.value=day
      const x=68+480*(day-1)/Math.max(1,end-1)
      line.setAttribute('x1',x);line.setAttribute('x2',x)
      dot.setAttribute('cx',x);dot.setAttribute('cy',16+160*(hi-a[day-1])/Math.max(1,hi-lo))
      const final=day===data.days&&!data.partial
      const index=final?b.length-1:Math.min(day,b.length)-1
      const text=day+' 日累计 '+cash(a[day-1])+(b.length?'　'+(data.count===1?'上月':final?'整月均值':'同期均值')+' '+cash(b[index]):'')
      el('mr-read').textContent=text
      slider.setAttribute('aria-valuetext',text)
      button.textContent='查看 '+Number(filters.month)+' 月 '+day+' 日流水 ↗'
      button.onclick=()=>view({...filters,q:data.period+'-'+pad(day)})
    }
    slider.style.width=(480/570*100*(data.days-1)/Math.max(1,end-1))+'%'
    slider.oninput=()=>update(+slider.value)
    graph.onpointermove=e=>{
      if(e.pointerType==='touch')return
      const rect=graph.getBoundingClientRect()
      const d=1+Math.round(((e.clientX-rect.left)/rect.width*570-68)/480*(end-1))
      update(Math.max(1,Math.min(d,data.days)))
    }
    update(data.days)
  }
  function categoryChanges(data){
    if(changeSide==='expense')return data.changes
    const amounts=part=>new Map(group(part.rows.filter(r=>bucket(r)==='income'),categoryGroup,signed))
    const now=amounts(data.current),before=data.canCompare?amounts(data.prior):new Map()
    return [...new Set([...now.keys(),...before.keys()])].map(name=>{
      const value=now.get(name)||0,total=before.get(name)||0
      const prior=Math.sign(total)*Math.round(Math.abs(total)/data.count)||0
      return {name,value,before:prior,delta:data.canCompare?value-prior:null}
    }).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)||b.value-a.value)
  }
  function monthChanges(data){
    const {canCompare}=data,expense=changeSide==='expense',rows=categoryChanges(data)
    const header='<div class="mr-tabs" role="group" aria-label="分类对比">'+['expense','income'].map((k,i)=>
      '<button data-side="'+k+'" aria-pressed="'+(changeSide===k)+'">'+(i?'收入':'支出')+'</button>').join('')+'</div>'
    const list=rows.map(({name,value,before,delta},i)=>{
      const tone=!delta?'':(expense?delta<0:delta>0)?'gain':'loss'
      const change=delta===0?'持平':(delta>0?'+':'')+cash(delta)
      const main='<button data-category="'+esc(name)+'" aria-label="'+esc(name)+'，所选月 '+cash(value)+'，查看明细">'+esc(name)+'</button>'
      return '<div class="mr-row" '+(i>=5?'hidden':'')+'>'+main+'<button data-category="'+esc(name)+'" aria-label="查看所选月'+esc(name)+'明细">'+cash(value)+'</button>'+
        (canCompare?'<button data-before="'+esc(name)+'" aria-label="查看'+baselineTitle(data)+esc(name)+'明细">'+cash(before)+'</button><span class="'+tone+'">'+change+'</span>':'')+'</div>'
    }).join('')
    return section(canCompare?'分类变化':'分类明细',header,rows.length?
      '<div class="mr-lines '+(canCompare?'':'mr-single')+'"><div class="mr-row mr-caps"><span>类别</span><span>所选月</span>'+
      (canCompare?'<span>'+(data.count===1?'上月':data.partial?'同期均值':'月均值')+'</span><span>变化</span>':'')+'</div>'+list+'</div>'+
      (rows.length>5?'<button class="fn-link mr-more" aria-expanded="false">查看全部 '+rows.length+' 类 ↓</button>':''):
      empty(expense?'暂无支出':'暂无收入'),'mr-changes')
  }
  function monthExplanation(key,list,f){
    const costs=list.filter(r=>bucket(r)==='expense')
    const refunds=sum(costs,r=>Math.max(0,signed(r)))
    const tuition=-sum(costs.filter(r=>r.分类==='学费'),signed)
    const moves=list.filter(r=>bucket(r)==='transfer')
    const incoming=sum(moves,r=>Math.max(0,signed(r)))
    const days=key===firstMonth()?Number(today().slice(-2)):new Date(Date.UTC(+key.slice(0,4),+key.slice(5),0)).getUTCDate()
    const line=(name,v)=>'<div><span>'+name+'</span><b>'+cash(v)+'</b></div>'
    const jump=(name,field)=>'<button class="fn-link" data-explain="'+field+'" data-key="'+key+'">'+name+' ↗</button>'
    const categories=group(moves,'分类',signed).map(([name])=>esc(name)).join('、')
    return '<div class="mr-explain"><div>'+jump('支出','expense')+
      line('消费原额',f.expense+refunds)+line('减去退款',refunds)+line('实际支出',f.expense)+
      (tuition?line('其中学费',tuition):'')+line('日均 · '+days+' 天',Math.round(f.expense/days))+'</div>'+
      '<div>'+jump('结余','net')+line('收入',f.income)+line('减去支出',f.expense)+
      (f.investment?line('加上投资净收益',f.investment):'')+line(f.net<0?'超出收入':'剩余',Math.abs(f.net))+'</div>'+
      (moves.length?'<div>'+jump('资金往来','transfer')+line('转入',incoming)+line('转出',incoming-f.transfer)+line(f.transfer<0?'净转出':'净转入',Math.abs(f.transfer))+
        '<small>'+categories+'，不计入收支。</small></div>':'')+'</div>'
  }
  function monthTable(data){
    const y=data.period.slice(0,4),last=firstMonth()
    const rows=report.filter(r=>r.日期.startsWith(y+'-')&&r.日期<=today())
    const headings=['月份','收入','支出','结余','计算明细']
    const months=[]
    for(let i=1;i<=12;i++){
      const m=y+'-'+pad(i)
      if(m>last)break
      const list=rows.filter(r=>r.日期.startsWith(m))
      const f=flow(list),flagged=missing.some(r=>r.日期.startsWith(m))
      const values=[f.income,f.expense,f.net]
      const detail='mr-info-'+m
      const toggle='<button class="mr-toggle" data-toggle="'+detail+'" aria-expanded="false" aria-controls="'+detail+
        '" aria-label="查看 '+i+' 月计算明细">怎么算<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg></button>'
      months.push('<tr class="mr-summary'+(m===data.period?' selected':'')+'"><td><button class="fn-link" data-period-open="'+m+'">'+
        i+' 月'+(m===last?'至今':'')+(flagged?' *':'')+' ↗</button></td>'+
        values.map((value,j)=>'<td data-caption="'+headings[j+1]+'" class="'+(j!==2?'':value<0?'loss':'gain')+'">'+
          (list.length?'<button class="year-jump" data-explain="'+['income','expense','net'][j]+'" data-key="'+m+
            '" aria-label="'+m+' '+headings[j+1]+' '+cash(value)+'，查看明细">'+cash(value)+'</button>':'—')+'</td>').join('')+'<td>'+(list.length?toggle:'')+'</td></tr>'+
        (list.length?'<tr id="'+detail+'" hidden class="mr-details"><td colspan="5">'+monthExplanation(m,list,f)+'</td></tr>':''))
    }
    return '<section class="mr-table"><h2>'+y+' 年逐月对账</h2><p>支出已扣除退款。结余 = 收入 − 支出'+
      (rows.some(r=>bucket(r)==='investment')?' + 当月投资净收益':'')+'。资金往来单列，不计入结余。</p>'+
      '<div class="scroll"><table><thead><tr>'+headings.map(t=>'<th>'+t+'</th>').join('')+'</tr></thead><tbody>'+
      months.reverse().join('')+'</tbody></table></div><p>年度投资结算和历史补充只计入年报。'+
      (missing.some(r=>r.日期.startsWith(y+'-'))?' * 部分流水缺少汇率。':'')+'</p></section>'
  }
  function monthReport(){
    const root=el('monthly-view'),period=selectedMonth||firstMonth()
    const y=period.slice(0,4),m=period.slice(-2)
    if(period<'2026-01'&&combined&&currency!=='CNY')switchUnit('ALL-CNY')
    const data=monthAverage({period,count:comparisonCount,today:today(),rows:report,missing,bucket,signed,categoryGroup,flow})
    const {current,prior,partial,periods,canCompare}=data
    const history=rollingMonths(period)
    const filters={...yearFilters(y),month:m}
    monthControls(period,data)
    const label=key=>Number(key.slice(-2))+' 月'
    const years=periods[0].slice(0,4)!==periods.at(-1).slice(0,4)
    const first=periods[0],last=periods.at(-1)
    const range=(first.slice(0,4)!==y?first.slice(0,4)+' 年 ':'')+
      (first===last?label(first):years?label(first)+' 至 '+last.slice(0,4)+' 年 '+label(last):Number(first.slice(5))+'–'+label(last))
    const reason=current.missing||prior.missing?'部分流水缺汇率，暂停对比':'可比流水不足，暂停对比'
    const scope=y+' 年 '+label(period)+(partial?' 1–'+data.days+' 日':'')+'　·　'+(canCompare?
      '对比 '+range+(partial?'同期':'')+(data.count>1?'均值':''):reason)
    const picker='<select id="mr-baseline" aria-label="对比基准">'+[1,3,6,12].map(n=>
      opt(String(n),n===1?'上月':'前 '+n+' 个月平均',String(comparisonCount))).join('')+'</select>'
    const shortcuts=current.investment?'<button data-investment>含投资净收益 '+cash(current.investment)+' ↗</button>':''
    const show=current.rows.length>0
    const bridge=netPanel(data)
    root.innerHTML='<div class="mr-scope"><span>'+scope+'</span><div class="mr-compare">'+picker+
      (show?'<button class="fn-link" data-all>'+current.rows.length+' 笔明细 ↗</button>':'')+'</div></div>'+
      (show?monthlyKpis(data)+bridge.html+'<div class="mr-pair">'+monthCurve(data)+monthChanges(data)+'</div>':
        '<div class="box fn-empty">'+(current.missing?'当月流水缺少汇率，可切换原币查看':'这个月暂无 '+esc(currency)+' 已入账记录')+'</div>')+
      (shortcuts?'<div class="mr-shortcuts">'+shortcuts+'</div>':'')+
      '<div class="mr-pair mr-history">'+yearTrend(history)+spendCalendar(data)+'</div>'+monthTable(data)
    el('mr-baseline').onchange=e=>{
      comparisonCount=Number(e.target.value)
      viewPrefs.save('report.baseline',e.target.value)
      monthReport()
      el('mr-baseline').focus({preventScroll:true})
    }
    bindMonthCurve(root,data,filters)
    bindYearTrend(root,history)
    bindSpendCalendar(root,data,filters)
    root.onclick=e=>{
      const b=e.target.closest('button')
      if(!b)return
      const d=b.dataset
      if('netList' in d){bridge.open(Number(d.netList));return}
      if(d.periodOpen){
        openMonth(d.periodOpen)
        window.scrollTo({top:0,behavior:reduced.matches?'instant':'smooth'})
      }else if(d.side){
        changeSide=d.side
        viewPrefs.save('report.side',changeSide)
        root.querySelector('.mr-changes').outerHTML=monthChanges(data)
        root.querySelector('[data-side="'+changeSide+'"]').focus({preventScroll:true})
      }else if(b.classList.contains('mr-more')){
        const expanded=b.getAttribute('aria-expanded')!=='true'
        b.setAttribute('aria-expanded',String(expanded))
        const rows=root.querySelectorAll('.mr-row:not(.mr-caps)')
        rows.forEach((item,i)=>item.hidden=i>=5&&!expanded)
        b.textContent=expanded?'收起 ↑':'查看全部 '+rows.length+' 类 ↓'
      }else if(d.category){
        view({...filters,flow:changeSide,categoryGroup:d.category})
      }else if(d.before){
        const matches=prior.rows.filter(r=>bucket(r)===changeSide&&categoryGroup(r)===d.before)
        view({...yearFilters(''),ids:new Set(matches.map(r=>r.id)),flow:changeSide,categoryGroup:d.before,
          comparison:range+(partial?'同期':'')+'合计 · '+data.count+' 个月'})
      }else if(d.toggle){
        const panel=el(d.toggle)
        panel.hidden=!panel.hidden
        b.setAttribute('aria-expanded',String(!panel.hidden))
      }else if(d.explain){
        const scope={...filters,month:d.key.slice(-2)}
        view({...scope,flow:d.explain==='net'?'':d.explain})
      }else if('all' in d||d.metric==='net')view(filters)
      else if(d.metric)view({...filters,flow:d.metric})
      else if('investment' in d)view({...filters,flow:'investment'})
    }
  }
