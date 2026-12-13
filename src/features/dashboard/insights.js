  // The morning task writes the analysis. The page only renders it and resolves its evidence.
  const actionStore='finance-insights-reviewed-v1'
  function insightKey(item){
    const text=JSON.stringify([item.title,item.metric,item.body,item.filter])
    let id=2166136261
    for(let i=0;i<text.length;i++)id=Math.imul(id^text.charCodeAt(i),16777619)
    return (id>>>0).toString(16)
  }
  function reviewedInsights(){
    try{
      const saved=JSON.parse(bookStore.getItem(actionStore)||'[]')
      if(Array.isArray(saved))return new Set(saved)
    }catch{}
    return new Set()
  }
  function insights(){
    const a=pack.advice
    if(!a?.items?.length)return ''
    const done=reviewedInsights()
    const cards=a.items.map((item,i)=>{
      const checked=done.has(insightKey(item))
      return '<div class="ai-entry"><div class="ai-line"><h3>'+esc(item.title)+'</h3>'+
        '<button type="button" class="ai-done" aria-pressed="'+checked+'" aria-label="标记已处理 · '+esc(item.title)+'" title="标记已处理或撤销">'+
        '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 10 3.3 3.5L15 6.5"/></svg></button></div>'+
        (item.metric?'<strong>'+esc(item.metric)+'</strong>':'')+
        '<p>'+esc(item.body)+'</p><button type="button" class="fn-link" data-insight="'+i+'">'+
        esc(item.action||'查看相关明细')+' <span aria-hidden="true">↗</span></button></div>'
    }).join('')
    const note=[a.missing?Number(a.missing)+' 笔缺汇率':'',edits?.size?'尚未计入浏览器手动修改':''].filter(Boolean).join(' · ')
    const caption='<small>截至 '+esc(a.through)+' · 人民币</small>'
    return section('<span class="ai-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 14c5-1 7-3 8-9 1 6 3 8 8 9-5 1-7 3-8 9-1-6-3-8-8-9ZM19 1v6m-3-3h6"/></svg></span>AI 财务建议',
      caption,'<div class="ai-list">'+cards+'</div><div class="ai-pager">'+a.items.map((item,i)=>
        '<button aria-label="第 '+(i+1)+' 条建议" aria-pressed="'+(i===0)+'"></button>').join('')+'</div>'+
      '<small class="ai-note" '+(note?'':'hidden')+'>'+esc(note)+'</small>','fn-advice')
  }
  function bindInsights(root){
    const list=root.querySelector('.ai-list')
    if(!list)return
    const dots=root.querySelectorAll('.ai-pager button'),items=pack.advice.items
    const showIndex=i=>dots.forEach((d,j)=>d.setAttribute('aria-pressed',String(j===i)))
    list.onscroll=()=>showIndex(Math.round(list.scrollLeft/(list.clientWidth||1)))
    dots.forEach((dot,i)=>dot.onclick=()=>list.scrollTo({left:i*list.clientWidth,behavior:reduced.matches?'instant':'smooth'}))
    list.querySelectorAll('.ai-entry').forEach((card,i)=>{
      const item=items[i],button=card.querySelector('.ai-done')
      button.onclick=()=>{
        const state=reviewedInsights(),id=insightKey(item)
        const on=button.getAttribute('aria-pressed')!=='true'
        if(on)state.add(id);else state.delete(id)
        try{bookStore.setItem(actionStore,JSON.stringify([...state].slice(-150)))}
        catch{
          const note=root.querySelector('.ai-note')
          note.hidden=false;note.textContent='浏览器存储不可用，处理状态只在当前页面生效。'
        }
        button.setAttribute('aria-pressed',String(on))
        motion(button,[{scale:.86},{scale:1.1},{scale:1}],190)
      }
      card.querySelector('[data-insight]').onclick=()=>{
        const f=item.filter
        // Multi-date suggestions target only their supporting receipts, including across months.
        const evidence=active.filter(r=>bucket(r)!=='transfer'&&r.来源!=='历史补充'&&r.来源!=='年度结算'&&
          r.日期.slice(0,4)===f.year&&(!f.month||r.日期.slice(5,7)===f.month)&&
          (!f.days||f.days.includes(r.日期))&&(!f.months||f.months.includes(r.日期.slice(5,7)))&&
          (!f.type||reportingKind(r)===f.type)&&(!f.category||r.分类===f.category)&&
          (!f.categories||f.categories.includes(r.分类))&&fx.quote(r,'CNY'))
        view({ids:new Set(evidence.map(r=>r.id)),evidence:true,base:'CNY'})
      }
    })
  }
  function metrics(list){
    if(!list.length)return ''
    const f=flow(list),actual=list.filter(r=>r.来源!=='历史补充'&&r.来源!=='年度结算')
    const adjustments=list.filter(r=>r.来源==='历史补充').length
    const costs=actual.filter(spending).map(cents).sort((a,b)=>a-b)
    const middle=costs.length>>1
    const median=costs.length?Math.round((costs[middle]+costs[Math.floor((costs.length-1)/2)])/2):0
    const largest=costs.slice(-5).reduce((n,value)=>n+value,0),gross=costs.reduce((n,value)=>n+value,0)
    const rate=f.income>0?((f.income-f.expense)*100/f.income).toFixed(1)+'%':'—'
    const items=[
      ['收支结余率',rate,'普通收入扣除净支出后占比'],
      ['最大 '+Math.min(5,costs.length||5)+' 笔支出占比',gross?(100*largest/gross).toFixed(1)+'%':'—',gross?'合计 '+cash(largest)+' · 按消费原额':'暂无支出记录'],
      ['单笔支出中位数',costs.length?cash(median):'—','按实际支出原额统计'],
      ['记账天数',new Set(actual.map(r=>r.日期)).size+' 天',textNum(actual.length)+' 笔流水'+(adjustments?' · '+adjustments+' 项年度补充':'')+(list.some(r=>r.来源==='年度结算')?' · 已年结':'')]
    ]
    return '<div class="fn-summary">'+items.map(([label,value,sub])=>'<div><span>'+label+'</span><b>'+esc(value)+'</b><small>'+sub+'</small></div>').join('')+'</div>'
  }
  function reconciliation(listed){
    const panel=el('annual-audit')
    panel.hidden=currency!=='CNY'||!pack.audit.length
    if(panel.hidden)return
    const notes=[...new Set(pack.audit.map(a=>a.提示).filter(Boolean))]
    panel.querySelector('summary').textContent='历史对账 · '+pack.adjustments.length+' 项年度补充'
    const columns=['收入年度','支出年度','投资年度']
    const centsOf=val=>Math.round(Number(val||0)*100)
    const value=n=>n===0?'—':(n>0?'+':'')+fmt(n)
    const rows=pack.audit.slice().reverse().map(a=>{
      const chosen=listed.find(r=>r.年份===a.年份)
      const diff=columns.map(key=>centsOf(a.补充[key]))
      const start=sum(columns,k=>centsOf(a.明细[k]))
      const target=sum(columns,k=>centsOf(a.年报[k]))
      const linkRow=(source,label,flow='')=>'<button class="year-jump" data-year="'+a.年份+'" data-flow="'+flow+'" data-source="'+source+'">'+label+' ↗</button>'
      return '<tr><td>'+linkRow('',esc(a.年度))+'</td><td>'+fmt(start)+'</td>'+
        diff.map((n,i)=>'<td>'+(n?linkRow('历史补充',value(n),['income','expense','investment'][i]):'—')+'</td>').join('')+
        '<td>'+fmt(target)+'</td><td>'+value(-Number(chosen?.往来净额||0))+'</td><td>'+value(centsOf(chosen?.年度结余)+Number(chosen?.往来净额||0)-target)+'</td></tr>'
    }).join('')
    el('audit').innerHTML='<p>补充项按原年报与导出明细的差额计算，只进入年度合计。收入、支出和投资三列按对结余的影响标正负，个人结余另扣除资金往来。</p>'+
      '<div class="scroll"><table><thead><tr><th>年度</th><th>底稿结余</th><th>收入补充</th><th>支出补充</th><th>投资补充</th><th>原年报结余</th><th>剔除资金往来</th><th>后续变动</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
      notes.map(note=>'<p class="audit-warn">'+esc(note)+'</p>').join('')
    panel.querySelectorAll('button').forEach(b=>b.onclick=()=>view({...yearFilters(b.dataset.year),source:b.dataset.source,flow:b.dataset.flow}))
  }
