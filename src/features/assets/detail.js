function trace(ids,label){
  return ids.length?`<button class="as-trace" data-trace="${esc(ids.join('|'))}">${icon('link')}${esc(label)}${icon('arrow')}</button>`:''
}
function costSummary(i){
  const lines=[['购入',i.buy.value],['另计费用',i.additions],['转卖回款',i.recovered]]
  const caption=i.ended?'持有期截至 '+i.a.end+'，天数已固定。':'按实际持有天数计算，含购入当天。'
  const paid=i.paidParts.length?'<p>分期本金 '+i.paidParts.length+' 笔，共 '+money(i.paid)+'，已含在购入价。</p>':''
  const label=lines.map(([name,value],index)=>(index?'<i aria-hidden="true">'+(index===1?'+':'−')+'</i>':'')+
    '<span><small>'+name+'</small><b>'+money(value)+'</b></span>').join('')
  return '<div class="as-cost-details"><div aria-label="购入加另计费用减转卖回款">'+label+'</div>'+paid+
    '<p>'+esc(caption)+'</p></div>'
}
function priceEvidence(p){
  const priceLine=(code,q)=>code===base?'原币':!q?'缺汇率':
    [q.source||'参考价',q.date||'',q.rate?'1 '+code+' = '+q.rate+' '+base:'',q.estimated?'估算':''].filter(Boolean).join(' · ')
  const lines=p.receipts.map(({row,quote})=>'<li><div><b>'+esc(row.日期)+' · '+esc(row.类型)+'</b><span>'+
    esc(money(cents(row),row.币种))+'</span></div><small>'+esc(priceLine(row.币种,quote))+
    (row.币种!==base&&quote?' · '+money(quote.value):'')+'</small>'+trace([row.id],'打开流水')+'</li>')
  if(!p.follow&&p.currency!==base)lines.unshift('<li><small>记录金额 · '+esc(priceLine(p.currency,p.quote))+'</small></li>')
  if(!lines.length)return ''
  return '<details class="as-evidence"><summary>金额依据'+(p.receipts.length?' · '+p.receipts.length+' 笔':'')+'</summary><ul>'+lines.join('')+'</ul></details>'
}
function transaction(p){
  const amount=money(p.follow&&p.native!==null?p.native:Math.round(p.amount*100),p.currency)
  const subtitle=[p.date||'日期待补',p.role?expenseRoles[p.role]:'',p.outside?'日期在持有期外，待核对':'',p.bundle?'多笔购入':'',p.included?'已含在总价':p.future?'尚未计入':p.kind==='extra'?'另计费用':'',
    p.standalone?'单独记录 · 无需关联':p.invalid?'原明细已变更':p.refundIssue?p.refundIssue+'，保留原价':p.follow?'随明细同步':p.ids.length?'保留原价':'未关联'].filter(Boolean)
  const diff=p.refundIssue?'退款待核':!p.follow&&p.delta!=null&&p.delta!==0?`账单${p.delta>0?'多':'少'} ${money(Math.abs(p.delta),p.currency)}`:''
  const groups=[...new Set(p.linked.filter(Boolean).map(r=>[...new Set([categoryGroup(r),r.分类].filter(Boolean))].join(' › ')))]
  const hints=p.candidates.filter(id=>model.index.has(id)&&!p.ids.includes(id))
  return `<div class="as-charge">
    <div><b>${esc(p.name)}</b><strong>${p.kind==='sale'?'−':''}${amount}</strong></div>
    <div><small>${subtitle.join(' · ')}</small>${p.currency!==base?`<small>${p.value==null?'缺汇率':'折合 '+money(p.value)}</small>`:''}</div>
    ${priceEvidence(p)}
    ${groups.length?`<small>账单分类 · ${esc(groups.join('、'))}</small>`:''}
    <div>${trace(p.ids,'查看 '+p.ids.length+' 笔明细')||trace(hints,'核对 '+hints.length+' 笔候选')}${diff?`<span class="as-alert">${diff}</span>`:''}</div></div>`
}
function detail(id){
  const i=cache.find(r=>r.a.id===id)
  if(!i){if(dialog.open)close();return}
  selected=id
  const a=i.a
  const goal=a.target?a.target.toLocaleString('zh-CN',{maximumFractionDigits:3})+' '+a.currency:''
  const progress=i.required?Math.min(100,Math.floor(100*i.days/i.required)):0
  const eta=progress===100?'已达标':i.ended?'退役时未达到目标':i.eta?`${i.eta} 预计达标 · 剩 ${num(i.required-i.days)} 天`:'需补汇率或调整目标'
  const warranty=a.warranty?`${a.warranty}${i.warranty===null?'':i.warranty<0?' · 已到期':i.warranty===0?' · 今日到期':' · 剩 '+i.warranty+' 天'}`:''
  const ids=assetLinks(a)
  const source=!a.photo&&images[id]?.note
  const flags=[i.excess&&'已含费用超过购入金额，请核对分期本金和配件。',i.buy.bundle&&!a.bundleVerified&&'购入有多笔支出。请检查分期、配件是否重复，再到编辑中确认。',i.missing&&'缺少汇率，暂不计入折算汇总。',i.estimated&&'早期交易缺历史汇率，以当日参考价估算。',i.buy.invalid&&'原账单已不可用，暂按设备记录金额计算。'].filter(Boolean)
  popup(a.name,`<div data-device="${id}" class="as-detail">
    <div class="as-profile"><div class="as-stage">${art(a)}</div><div>${badge(i)}
      <h3>${money(i.cost)}</h3><span>持有净成本 · ${num(i.days)} 天</span>
      <p>${dayCost(i.daily)} / 天</p>
      <div class="as-actions">${pill('edit','编辑','edit')}${star(a)}</div></div>
    </div>
    ${source?`<small class="as-source">${esc(source)}</small>`:''}
    ${flags.length?`<p class="as-warn">${flags.join(' ')}</p>`:''}
    ${costSummary(i)}
    ${dailyChart(i)}
    ${goal?`<div class="as-goal"><b>日均目标 ${goal}</b><span>${progress}%</span><progress value="${progress}" max="100"></progress><small>${eta}</small></div>`:''}
    <div class="as-section"><h3>费用记录</h3>${pill('extra','追加费用','plus')}</div>
    ${i.parts.map(transaction).join('')}
    ${a.end&&!i.sale?`<div class="as-charge">已退役 · ${esc(a.end)} · 无回款</div>`:''}
    ${ids.length>1?trace(ids,'全部关联明细'):''}
    ${a.reason?`<div class="as-note"><b>导入时的核对说明</b><p>${esc(a.reason)}</p></div>`:''}
    <div class="as-section"><h3>设备信息</h3>${pill('edit','修改信息')}</div>
    <dl><dt>分类</dt><dd>${esc(a.category)}</dd>
      ${a.finish?`<dt>外观与配色</dt><dd>${esc(a.finish)}</dd>`:''}
      ${warranty?`<dt>保修截止</dt><dd>${esc(warranty)}</dd>`:''}
      ${a.tags?.length?`<dt>标签</dt><dd>${a.tags.map(esc).join(' · ')}</dd>`:''}
      ${a.note?`<dt>备注</dt><dd>${esc(a.note)}</dd>`:''}
      ${a.source?`<dt>来源</dt><dd>${esc(a.source)}</dd>`:''}
    </dl>
    <small>已含在总价的配件只作拆分展示。修改设备费用不会改写账单。可在编辑中设置保修和日均目标。</small>
  </div>`)
}
function download(filename,data,type){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data],{type}))
  a.download=filename
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
function manage(){
  selected=''
  popup('设备数据',`<p>导出本次筛选结果，或备份当前浏览器对设备的修改。恢复只替换本机设备修改，不改动账单和原始导入文件。</p>
    <div class="as-actions">${pill('csv','导出 '+seenList.length+' 件 CSV','save')}${pill('export','备份修改')}${pill('import','恢复文件')}</div>
    <input type="file" accept=".json" hidden><p role="status"></p><button class="as-btn" hidden data-apply>确认恢复</button>
    <small>更换设备时也需迁移原始数据目录和明细备份。文件含私人信息，请勿上传到公开仓库。</small>`,'manage')
  const click=(name,fn)=>dialog.querySelector(`[data-as="${name}"]`).onclick=fn
  const file=dialog.querySelector('input'),msg=dialog.querySelector('[role=status]'),apply=dialog.querySelector('[data-apply]')
  click('csv',()=>{
    const safe=v=>'"'+(/^[=+@\-\t\r]/.test(v)&&typeof v==='string'?"'":'')+String(v??'').replaceAll('"','""')+'"'
    const data=[['名称','类别','状态','购入日','购入原币','原价','退役日','回收币种','回收','保修','使用天数','汇总币种','净成本','日均','关联笔数','附加费用','备注','外观与配色'],
      ...seenList.map(i=>[i.a.name,i.a.category,status(i),i.a.date,i.a.currency,i.a.price,i.a.end,i.a.saleCurrency||i.a.currency,i.a.sale,
        i.a.warranty,i.days,base,i.cost==null?'':i.cost/100,i.daily==null?'':Number((i.daily/100).toFixed(3)),assetLinks(i.a).length,
        i.extras.map(e=>`${e.date||'日期待补'} ${expenseRoles[e.role]} ${e.name} ${e.currency} ${e.follow&&e.native!==null?e.native/100:e.amount} ${e.included?'已含':'另计'}`).join(' / '),i.a.note,i.a.finish])]
    download('devices-'+today()+'.csv','\ufeff'+data.map(r=>r.map(safe).join(',')).join('\r\n'),'text/csv')
  })
  click('export',()=>{
    if(store.error()){msg.textContent=store.error();return}
    download('folio-devices-'+today()+'.json',JSON.stringify({version:'devices-v1',demo:config.demo,patches:store.snapshot()}),'application/json')
  })
  click('import',()=>{apply.hidden=true;file.click()})
  file.onchange=async()=>{
    const f=file.files[0]
    if(!f)return
    file.value=''
    try{
      if(f.size>8*1024*1024)throw Error('文件太大。')
      const input=JSON.parse(await f.text())
      if(input.version!=='devices-v1'||input.demo!==config.demo||!Array.isArray(input.patches))throw Error('请选择本账本的设备备份。')
      const expected=bookStore.getItem(store.key)
      const size=store.preview(input.patches)
      msg.textContent=`共 ${input.patches.length} 项本机变更，恢复后共 ${size} 件设备。`
      apply.hidden=false
      apply.onclick=()=>bookStore.change(()=>{
        store.restore(input.patches,expected);close();reset();show()
      },apply,text=>{msg.textContent=text})
    }catch(e){msg.textContent=e.message}
  }
}
