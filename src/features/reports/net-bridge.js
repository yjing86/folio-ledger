// All financial arithmetic uses the already priced rows, in integer cents.
// The source ID is the only bridge back to the original currency and price.
function netBridge(data,{signed,bucket,categoryGroup}){
  const round=(total,count)=>Math.sign(total)*Math.round(Math.abs(total)/count)||0
  function kind(r){
    const group=bucket(r)
    if(group!=='expense')return group
    if(signed(r)<0)return 'purchase'
    return categoryGroup(r)==='报销抵扣'?'reimbursed':'refund'
  }
  const categories={income:'普通收入',purchase:'消费原额',refund:'退款',reimbursed:'报销抵扣',investment:'投资净收益',transfer:'资金往来'}
  const parts=Object.entries(categories).map(([key,label])=>{
    const current=data.current.rows.filter(r=>kind(r)===key)
    const prior=data.prior.rows.filter(r=>kind(r)===key)
    const total=list=>list.reduce((sum,r)=>sum+signed(r),0)
    const value=total(current),before=data.canCompare?round(total(prior),data.count):null
    return {label,key,current,prior,value,before,impact:data.canCompare&&key!=='transfer'?value-before:null}
  })
  const contributing=parts.filter(p=>p.key!=='transfer')
  const delta=data.canCompare?data.current.net-data.prior.net:null
  const rounding=delta===null?null:delta-contributing.reduce((s,p)=>s+p.impact,0)
  const driver=contributing.filter(p=>p.impact).sort((a,b)=>Math.abs(b.impact)-Math.abs(a.impact))[0]
  return {parts,driver,delta,rounding}
}

function fullMonthReference({data,rows,missing,bucket,signed}){
  const windows=new Map(data.periods.map(month=>[month,{month,rows:[],unpriced:0,net:0}]))
  for(const r of rows){
    const slot=windows.get(r.日期.slice(0,7))
    if(!slot||r.日期.length!==10||bucket(r)==='transfer')continue
    slot.rows.push(r)
    slot.net+=signed(r)
  }
  for(const r of missing){
    const slot=windows.get(r.日期.slice(0,7))
    if(slot&&r.日期.length===10)slot.unpriced++
  }
  const all=[...windows.values()],usable=all.filter(w=>w.rows.length&&!w.unpriced)
  const total=usable.reduce((sum,w)=>sum+w.net,0)
  return {all,usable,mean:usable.length===data.count?Math.sign(total)*Math.round(Math.abs(total)/usable.length)||0:null}
}
