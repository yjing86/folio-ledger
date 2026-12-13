function plannerBackup(state,demo,date){
  return JSON.stringify({format:'folio-planner',version:1,demo,date,state},null,2)
}
function readPlannerBackup(raw,demo,labels){
  let data
  try { data=JSON.parse(raw) } catch { throw Error('请选择有效的 JSON 文件。') }
  if(data?.format!=='folio-planner'||data.version!==1)throw Error('请选择开卡计划导出的备份。')
  if(data.demo!==demo)throw Error('演示版和个人版不能互相恢复。')
  const {cards,months,extra}=data.state||{}
  const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
  const validID=id=>/^[a-z0-9-]+$/.test(id)&&!Object.hasOwn(Object.prototype,id)
  const month=v=>v===undefined||v===''||isMonth(v)
  const text=(v,n)=>v===undefined||typeof v==='string'&&v.length<=n
  const flag=v=>v===undefined||typeof v==='boolean'
  const validCard=([id,s])=>validID(id)&&record(s)&&
    (!s.status||Object.hasOwn(labels,s.status))&&text(s.status,20)&&month(s.target)&&
    text(s.note,500)&&flag(s.pinned)&&flag(s.reports)
  if(!record(cards)||!record(months)||!Array.isArray(extra)||
    !Object.entries(cards).every(validCard)||!Object.entries(months).every(([id,m])=>validID(id)&&month(m))||
    !extra.every(r=>record(r)&&text(r.label,80)&&r.label?.trim()&&month(r.month))){
    throw Error('备份中有无效的卡片、状态或月份。当前计划已保留。')
  }
  return {cards,months,extra}
}
