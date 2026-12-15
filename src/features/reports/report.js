  function settlementSnapshot(y){
    let recorded=0
    for(const r of rows){
      if(r.来源==='年度结算'||r.状态!=='已入账'||yearOf(r)!==y||bucket(r)!=='investment')continue
      const q=fx.quote(r,'CNY')
      if(q)recorded+=Math.sign(signed(r))*q.value
    }
    return {amount:edits?.get('settlement-'+y)?.amount??null,recorded}
  }
  function settle(requested){
    const currentYear=+today().slice(0,4)
    const years=Array.from({length:Math.max(0,currentYear-2025)},(_,i)=>String(currentYear-i))
    if(!years.length)return
    const versions=new Map(years.map(y=>[y,editVersion('settlement-'+y)]))
    function update(y,value){
      const id='settlement-'+y
      if(value===null&&!confirm('撤销 '+y+' 年投资结算？仍会保留原有明细。'))return false
      if(!commit(value===null?[]:[annualTarget(y,value)],value===null?id:null,versions.get(y)))return false
      if(page==='#home'){year=y;month=''}
      show(page,true)
      return true
    }
    openSettlement({year:years.includes(requested)?requested:years[0],years,
      current:settlementSnapshot,save:update,clear:y=>update(y,null)})
  }
  function awaitingSettlement(y){
    return y>='2026'&&!edits?.has('settlement-'+y)
  }
  function yearReport(){
    const listed=[]
    let invest=0,total=0
    for(const y of yearsList().reverse()){
      if(combined&&currency!=='CNY'&&y<'2026')continue
      const period=report.filter(r=>yearOf(r)===y)
      if(!period.length)continue
      const {income,expense,investment:gain,net,transfer}=flow(period)
      // Rewards are already part of income. Use the same rows for subtotals and drill-downs.
      const rewards=period.filter(isBankReward)
      const baseline=currency==='CNY'?historicYears.find(r=>r.年度===y||y===early&&r.年度.includes('以前')):null
      const parts=Object.fromEntries(group(period.filter(r=>bucket(r)==='investment'),'分类',signed).map(([k,v])=>[k,v/100]))
      const pending=awaitingSettlement(y)&&(combined||currency==='CNY')
      const details=baseline?.投资&&Math.round(baseline.投资年度*100)===gain?baseline.投资:parts
      invest+=gain; total+=net
      listed.push({年度:baseline?.年度||y,年份:y,币种:currency,收入年度:income/100,支出年度:-expense/100,年度结余:net/100,
        投资年度:gain/100,投资总计:invest/100,资产总计:total/100,投资:details,待结算:pending,
        往来净额:transfer,往来笔数:period.filter(r=>bucket(r)==='transfer').length,奖励小计:sum(rewards,signed),奖励编号:rewards.map(r=>r.id)})
    }
    el('annual-switch').innerHTML=unit()+'<button>查看明细 ↗</button><button class="fn-main" id="annual-settle">年度投资结算</button>'
    el('annual-switch').querySelector('select').onchange=e=>{selectUnit(e.target.value);yearReport()}
    el('annual-switch').querySelector('button').onclick=()=>yearView(listed.at(-1)?.年份||'')
    el('annual-settle').onclick=()=>settle()
    el('annual-note').textContent=listed.length?'结余 = 普通收入 − 净支出 + 投资净收益。公积金提取、家庭支持等资金往来单列。投资按年结算。':'暂无该币种的已入账明细。'
    el('annual-fx').innerHTML=combined?rateBar()+pendingNote():''
    if(combined&&currency!=='CNY')el('annual-note').textContent+=' '+unitLabel(currency)+'折算及累计从 2026 年开始，投资结算仍填写人民币。'
    bindRates(el('annual-fx'))
    el('year-rows').closest('.scroll').hidden=!listed.length
    el('year-rows').closest('.scroll').previousElementSibling.hidden=!listed.length
    function cumulative(row,investment){
      const items=report.filter(r=>yearOf(r)<=row.年份&&(investment?bucket(r)==='investment':bucket(r)!=='transfer'))
      const comparison='截至 '+row.年度+' · '+(investment?'累计投资收益':'累计结余')
      view({...yearFilters(''),ids:new Set(items.map(r=>r.id)),comparison})
    }
    printAnnual(listed,cash,cumulative)
    reconciliation(listed)
  }
