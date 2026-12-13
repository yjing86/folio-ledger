// Presentation groups never overwrite the detailed category, including browser edits.
// The same function drives dashboard totals, ledger filters, search and exports.
const categoryFamilies=new Map()
for(const [family,labels] of Object.entries({
  餐饮:['餐饮'],
  居住生活:['住房','住房押金','居家','宠物','快递'],
  交通出行:['交通','车'],
  旅行:['旅行','机票','酒店','证件签证'],
  购物预付:['服饰','美容','数码','礼品卡','预付充值'],
  教育办公:['学习','学费','办公'],
  医疗保险:['医疗','保险'],
  通信订阅:['通信','数字订阅','虚拟'],
  休闲娱乐:['娱乐'],
  人情往来:['礼物','红包'],
  工资薪酬:['工资','公积金'],
  补贴资助:['补贴','失业金','奖学金'],
  报销回款:['报销','退款回款','赔偿理赔','退税'],
  其他收入:['其他收入','返现奖励']
})){
  for(const label of [family,...labels])categoryFamilies.set(label,family)
}
function categoryGroup(row){
  if(row.来源==='历史补充')return '历史补充'
  if(bucket(row)==='investment')return '投资'
  if(isBankReward(row))return '银行奖励'
  if(row.分类==='红包'&&row.类型==='收入')return '其他收入'
  return categoryFamilies.get(row.分类)||(row.类型==='收入'?'其他收入':'其他支出')
}
