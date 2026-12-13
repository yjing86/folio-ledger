// A transaction has a cash direction and a separate reporting purpose.
// The build shares transfer and refund labels with the file-based reports.
function reportingKind(row){
  if(pack.transfers.includes(row.分类))return '资金往来'
  if(row.类型==='收入'&&pack.refundReceipts.includes(row.分类))return '退款'
  return row.类型
}
function bucket(row){
  const kind=reportingKind(row)
  if(kind==='资金往来')return 'transfer'
  if(kind==='退款')return 'expense'
  if(kind==='收入冲减')return 'income'
  if(pack.investment.includes(row.分类))return 'investment'
  return kind==='收入'?'income':'expense'
}
function families(groups){
  const map=new Map()
  for(const [group,labels] of Object.entries(groups)){
    for(const label of [group,...labels])map.set(label,group)
  }
  return map
}
const expenseGroups=families({
  餐饮:['外卖','咖啡','零食'],
  住房:['房租','水电','物业'],
  日用:['居家','快递','宠物','日用品'],
  交通:['车','打车','公交'],
  旅行:['机票','酒店','证件签证'],
  购物:['服饰','美容','数码'],
  学费:[],
  学习办公:['学习','办公'],
  医疗健康:['医疗','保险'],
  数字服务:['数字订阅','虚拟'],
  通信:['宽带','话费'],
  休闲娱乐:['娱乐'],
  礼物:['给对象'],
  人情往来:['红包'],
  礼品卡:['储值卡'],
  退款回款:['购物退款']
})
const incomeGroups=families({
  工资薪酬:['工资','奖金','绩效','实习工资','年终奖'],
  副业收入:['兼职','接单','自媒体','项目收入'],
  补贴资助:['补贴','失业金','奖学金','政府补贴','生活补助'],
  人情收入:['红包','礼金','亲友赠与'],
  其他收益:['返现奖励','平台奖励','活动奖励'],
  闲置变现:['二手出售','闲置出售'],
  其他收入:['其他','其它','退税','赔偿理赔']
})
function categoryGroup(row){
  if(row.来源==='历史补充')return '历史补充'
  const key=bucket(row)
  if(key==='transfer')return '资金往来'
  if(key==='investment')return '投资'
  if(isBankReward(row))return '银行奖励'
  if(key==='income')return incomeGroups.get(row.分类)||'其他收入'
  return expenseGroups.get(row.分类)||'其他支出'
}
