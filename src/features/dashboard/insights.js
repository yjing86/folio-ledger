  // 页面只呈现本机 Codex 任务已写入的分析，不在浏览器中拼装建议或传输流水。
  function insights(){
    const a=pack.advice
    if(!a?.items?.length)return ''
    const stamp=esc(a.asOf)+' · 人民币'
    const cards=a.items.map((item,i)=>'<button class="ai-entry" data-insight="'+i+'"><b>'+esc(item.title)+'<span aria-hidden="true">↗</span></b><span>'+esc(item.body)+'</span></button>').join('')
    const note=(a.missing?' 缺汇率 '+Number(a.missing)+' 笔。':'')+(edits?.size?' 本机手动修改尚未纳入建议。':'')
    return section('<span class="ai-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 14c5-1 7-3 8-9 1 6 3 8 8 9-5 1-7 3-8 9-1-6-3-8-8-9ZM19 1v6m-3-3h6"/></svg></span>AI 建议','<small>'+stamp+'</small>',
       '<div class="ai-list">'+cards+'</div><small>基于截至 '+esc(a.through)+' 的文件账本。'+note+'</small>','fn-advice')
  }
  function metrics(list){
    if(!list.length)return ''
    const f=flow(list),actual=list.filter(r=>r.来源!=='历史补充'&&r.来源!=='年度结算')
    const adjustments=list.filter(r=>r.来源==='历史补充').length
    const costs=actual.filter(spending).map(cents).sort((a,b)=>a-b)
    const middle=costs.length>>1
    const median=costs.length?Math.round((costs[middle]+costs[Math.floor((costs.length-1)/2)])/2):0
    const other=actual.filter(r=>bucket(r)==='expense'&&!['学费','住房押金'].includes(r.分类))
    const rate=f.income>0?((f.income-f.expense)*100/f.income).toFixed(1)+'%':'—'
    const items=[
      ['收支结余率',rate,'普通收入扣除净支出后占比'],
      ['日常净支出',cash(-sum(other,signed)),'扣除学费和住房押金'],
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
        '<td>'+fmt(target)+'</td><td>'+value(centsOf(chosen?.年度结余)-target)+'</td></tr>'
    }).join('')
    el('audit').innerHTML='<p>补充项按原年报与导出明细的差额计算，只进入年度合计。收入、支出和投资三列按对结余的影响标正负，后续补录和手动更改另列。</p>'+
      '<div class="scroll"><table><thead><tr><th>年度</th><th>底稿结余</th><th>收入补充</th><th>支出补充</th><th>投资补充</th><th>原年报结余</th><th>后续变动</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
      notes.map(note=>'<p class="audit-warn">'+esc(note)+'</p>').join('')
    panel.querySelectorAll('button').forEach(b=>b.onclick=()=>view({...yearFilters(b.dataset.year),source:b.dataset.source,flow:b.dataset.flow}))
  }
