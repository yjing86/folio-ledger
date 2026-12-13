// The month after the second anniversary is a conservative planning boundary.
function agesOut(month){
  const [y,m]=month.split('-').map(Number)
  return String(y+2+(m===12?1:0))+'-'+String(m%12+1).padStart(2,'0')
}
const isMonth=v=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v)&&v>='1900-01'
function countedAccount(product,saved){
  return saved?.status==='opened'&&(product.kind==='credit'||(product.kind==='business'&&saved.reports===true))
}
function assessWindow(months,current){
  const active=[]
  let unknown=0
  for(const month of months){
    if(!isMonth(month)||month>current){unknown++;continue}
    const end=agesOut(month)
    if(end>current)active.push(end)
  }
  active.sort()
  const n=active.length
  const headline=unknown?unknown+' 个开户月待补':n>=5?'已达 5/24 参考线':'距参考线还有 '+(5-n)+' 张'
  const note=unknown?'补全记录后再估算':n>=5?'预计 '+active[n-5]+' 降至 5 张以下':n?'下次移出 '+active[0]:'按已填写的记录估算'
  return {active,unknown,n,headline,note}
}
function summarizeQueue(products,cards,current){
  const queue=products.filter(p=>cards[p.id]?.status==='wish')
  const credit=queue.filter(p=>p.kind!=='debit')
  const debit=queue.filter(p=>p.kind==='debit')
  const targets=queue.map(p=>cards[p.id].target).filter(isMonth).sort()
  const next=targets.find(t=>t>=current)
  const sum=list=>list.reduce((total,p)=>total+Math.round(p.fee*100),0)/100
  return {queue,annual:sum(credit),monthly:sum(debit),credit:credit.length,debit:debit.length,
    next,overdue:targets.filter(t=>t<current).length,unscheduled:queue.length-targets.length}
}
function projectWindow(products,cards,current,assessment){
  const grouped=new Map()
  for(const p of products){
    const s=cards[p.id]
    if(!['wish','applied'].includes(s?.status)||!isMonth(s.target)||s.target<current)continue
    if(!grouped.has(s.target))grouped.set(s.target,[])
    grouped.get(s.target).push(p)
  }
  const ends=[...assessment.active]
  return [...grouped.keys()].sort().map(month=>{
    const batch=grouped.get(month)
    const added=batch.filter(p=>p.kind==='credit').length
    const before=ends.filter(end=>end>month).length
    for(let i=0;i<added;i++)ends.push(agesOut(month))
    const after=before+added
    const applies=batch.some(p=>p.kind!=='debit')
    const caution=!applies||assessment.unknown?'':before>=5?'月初已达参考线':after>5?'留意同月顺序':after===5?'达到参考线':''
    const label=!applies?'借记卡不计入':assessment.unknown?'待补开户月':before+'/24 → '+after+'/24'
    return {month,batch,caution,label}
  })
}
