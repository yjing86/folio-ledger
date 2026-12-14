  function netPanel(data){
    const bridge=netBridge(data,{signed,bucket,categoryGroup})
    const {parts,delta,driver,rounding}=bridge
    const reference=fullMonthReference({data,rows:report,missing,signed,bucket})
    const source=new Map(active.map(r=>[r.id,r]))
    const omitted=missing.filter(r=>r.日期.startsWith(data.period)&&Number(r.日期.slice(-2))<=data.days)
    const number=v=>v===null?'—':(v>0?'+':'')+cash(v)
    const tone=v=>v>0?'gain':v<0?'loss':''
    const priorLabel=data.count===1?'上月':'前 '+data.count+' 个月'
    const baseline=priorLabel+(data.partial?'同期':'')+(data.count>1?'均值':'')
    const coverage=data.count-data.incomplete.length
    const description=delta===null?'可比月份 '+coverage+' / '+data.count+'，未计作零':
      delta===0?'和'+baseline+'持平':'比'+baseline+(delta>0?'多 ':'少 ')+cash(Math.abs(delta))
    const note=driver&&delta!==null?'影响最大的是'+driver.label+'，使结余'+(driver.impact>0?'增加 ':'减少 ')+cash(Math.abs(driver.impact)):''
    const targets=[]
    const drill=(list,label,text)=>list.length?'<button class="ob-link" data-net-list="'+(targets.push({list,label})-1)+'" aria-label="'+esc(label+'，'+list.length+' 笔，查看明细')+'">'+esc(text)+'</button>':'<span>'+esc(text)+'</span>'
    const max=Math.max(1,...parts.map(p=>Math.abs(p.impact||0)))
    const rows=parts.filter(p=>p.key!=='transfer'&&(p.current.length||p.prior.length)).map(p=>{
      const scale=Math.abs(p.impact||0)/max*50
      return '<div class="nb-row"><b>'+p.label+'</b>'+
        drill(p.current,'本月'+p.label,number(p.value))+
        drill(p.prior,baseline+' · '+p.label+'合计',number(p.before))+
        '<div class="nb-impact '+tone(p.impact)+'"><span>'+number(p.impact)+'</span><i aria-hidden="true" style="--nb:'+scale+'%"></i></div></div>'
    }).join('')
    const transfer=parts.find(p=>p.key==='transfer')
    const changes=data.current.rows.map(r=>source.get(r.id)).filter(r=>r&&r.币种!==currency)
    const rates=new Map()
    for(const r of changes){
      const quote=fx.quote(r,currency)
      if(!quote)continue
      const label='1 '+r.币种+' = '+quote.rate+' '+currency+' · '+quote.date+' · '+quote.source
      if(!rates.has(label))rates.set(label,[])
      rates.get(label).push(r)
    }
    const priceRows=[...rates].map(([label,list])=>'<li><span>'+esc(label)+'</span>'+drill(list,'汇率依据',list.length+' 笔 ↗')+'</li>').join('')
    const currentTitle=data.partial?'本月 1 至 '+data.days+' 日':'所选整月'
    const header='<div class="nb-row nb-header"><span>对结余的影响</span><span>'+currentTitle+'</span><span>'+baseline+'</span><span>变化</span></div>'
    const balance='<div class="nb-row nb-total"><b>结余</b><b>'+number(data.current.net)+'</b><b>'+number(data.canCompare?data.prior.net:null)+'</b><b class="'+tone(delta)+'">'+number(delta)+'</b></div>'
    const coverageRow='<div class="nb-months">'+reference.all.map(w=>{
      const usable=!w.unpriced&&w.rows.length
      const value=usable?cash(w.net):w.unpriced?'缺汇率':'缺记录'
      return '<div><small>'+w.month+'</small>'+drill(w.rows,w.month+' 完整月已计价收支',value)+'</div>'
    }).join('')+'</div>'
    const fullRef='完整月参考 · '+reference.usable.length+' / '+data.count+' 个月'+
      (reference.mean===null?'，缺少完整样本':(data.count>1?'，月均结余 ':'，结余 ')+cash(reference.mean))
    const full='<details><summary>'+fullRef+'</summary><p class="ob-note">'+(data.partial?'上表只比较相同天数，完整月数据不与月中结余直接相减。':'')+
      '没有收支记录或缺汇率的月份不补零。点击金额查看对应月份的明细。</p>'+coverageRow+'</details>'
    const feeNote=omitted.length?'另有 '+drill(omitted,'本期待折算',omitted.length+' 笔缺汇率')+'，未计入。':''
    const summary='<summary><span><b>结余拆解</b><small>'+esc(note||'查看收入、消费、退款和报销的计算依据')+'</small></span><strong class="'+tone(delta)+'">'+esc(description)+'</strong></summary>'
    const body='<div class="nb-content"><p class="ob-note">'+esc(currency)+' · 收入 − 消费原额 + 退款 + 报销抵扣 + 投资净收益。按交易日折算，年结差额和历史补充只在年报体现。</p>'+
      header+rows+balance+
      (rounding?'<p class="ob-note">分项均值四舍五入后合计相差 '+number(rounding)+'，结余按汇总后均值计算。</p>':'')+
      '<p class="ob-note">点击金额核对原币流水。对比列按月显示均值，打开的是各月明细合计。'+feeNote+'</p>'+
      (transfer.current.length?'<p>本期资金往来净额 '+drill(transfer.current,'本期资金往来',number(transfer.value))+'，不计入结余。</p>':'')+
      (data.incomplete.length?'<p class="ob-note">不可比月份 '+data.incomplete.join('、')+'。</p>':'')+
      (priceRows?'<details><summary>汇率依据 · '+changes.length+' 笔</summary><ul>'+priceRows+'</ul></details>':'')+full+'</div>'
    return {html:'<details class="nb-panel box">'+summary+body+'</details>',
      open(index){
        const {list,label}=targets[index]
        view({ids:new Set(list.map(r=>r.id)),base:currency,comparison:label})
      }}
  }
