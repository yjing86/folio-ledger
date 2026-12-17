// A pending settlement must not conceal an amount already included in the net.
// An empty period differs from two entries whose signed total is zero.
function investmentDisplay(value,{pending=false,monthly=false,recorded=false}={}){
  if(monthly)return {label:'当月投资',value:recorded?value:'按年结算'}
  if(pending)return recorded?{label:'投资暂计',value}:{label:'投资净收益',value:'待结算'}
  return {label:'投资净收益',value}
}

// Store only the annual target. Recompute its difference from current ledger
// entries whenever a transaction, exchange rate or backup changes.
function annualTarget(year, amount) {
  if (!/^\d{4}$/.test(year) || year < '2026' || year > '9999' ||
      !Number.isSafeInteger(amount) || Math.abs(amount) > 99999999999999) {
    throw Error('请核对年度和投资净收益')
  }
  return {id:'settlement-'+year, amount}
}

function annualDifference(target, recorded, day) {
  const year=target.id.slice('settlement-'.length)
  const difference=target.amount-recorded
  if (!Number.isSafeInteger(difference)) throw Error('投资结算差额超出范围')
  const loss=difference<0
  // A year-only key keeps this entry out of date and monthly filters.
  return {
    id:target.id, 日期:year, 折算日期:day.slice(0,4)===year?day:year+'-12-31',
    金额:(Math.abs(difference)/100).toFixed(2), 币种:'CNY', 类型:loss?'支出':'收入',
    分类:loss?'投资亏损':'投资收益', 来源:'年度结算', 商户:'年度投资结算',
    备注:'仅计入年度 · 全年净收益 ¥'+(target.amount/100).toFixed(2),
    状态:'已入账', 渠道:'', 时区:'', 原分类:'', 定位:'', 汇率:''
  }
}
