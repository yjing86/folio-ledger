// A source may contribute several *different* deadlines. Collapse only a unique
// role/instant match, not everything received from the same employer.
function planDay(jobs,mail,now=Date.now()){
  const dateOnly=v=>/^\d{4}-\d\d-\d\d$/.test(v)
  const instant=(v,midnight=false)=>!v?Infinity:Date.parse(dateOnly(v)?v+(midnight?'T00:00:00+08:00':'T23:59:59.999+08:00'):v)
  const pending=m=>m.state==='待处理'||m.review
  const rank={'紧急':0,'重要':1,'一般':2}
  const events=[],news=[],seen=new Set()
  const norm=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/\s/g,'')
  const roles=(jobs?.upcoming||[]).filter(j=>Number.isFinite(instant(j.deadline))).map(job=>{
    const row={job,at:job.deadline,kind:job.event||'求职截止',review:!!job.needsReview,estimated:!!job.estimated,emails:[]}
    events.push(row)
    return row
  })
  for(const item of mail?.items||[]){
    if(item.done||item.state==='已完成'||seen.has(item.id))continue
    seen.add(item.id)
    const slots=[]
    if(item.eventAt&&agendaState(item.eventAt,item.eventEndAt,now)!=='past'){
      slots.push({at:item.eventAt,end:item.eventEndAt,kind:'日程'})
    }
    if(pending(item)&&item.deadline&&!slots.some(s=>instant(s.at)===instant(item.deadline))){
      slots.push({at:item.deadline,kind:'截止'})
    }
    if(!slots.length&&pending(item))slots.push({at:null,kind:'待处理'})
    if(!slots.length&&item.day===mail.date&&item.priority!=='一般')news.push(item)
    for(const slot of slots){
      const candidates=roles.filter(row=>{
        const j=row.job
        if(!slot.at||instant(row.at)!==instant(slot.at))return false
        if(item.careerId)return [j.id,...(j.attemptIds||[])].some(id=>String(id)===String(item.careerId))
        const identity=norm(j.company)
        return item.category==='求职'&&identity.length>=2&&[item.title,item.sender].some(v=>norm(v).includes(identity))
      })
      if(candidates.length===1){
        const row=candidates[0]
        row.emails.push(item)
        row.review||=!!item.review
        if(slot.end){row.at=slot.at;row.end=slot.end}
        row.estimated&&=!!item.estimated
      }else events.push({...slot,emails:[item],review:!!item.review,estimated:!!item.estimated})
    }
  }
  for(const row of events){
    const timed=Number.isFinite(instant(row.at))
    const state=timed?agendaState(row.at,row.end,now):''
    row.when=timed?instant(row.at,!!row.end):Infinity
    row.importance=Math.min(2,...row.emails.map(m=>rank[m.priority]??2))
    row.phase=state==='past'?'逾期':state==='live'?'进行中':
      row.when<=now+86400000?'24 小时内':row.review?'待复核':
      row.importance===0?'紧急':timed?'稍后':'待处理'
    // Estimates and undated mail never acquire an artificial past-due time.
    if(row.estimated&&row.phase==='逾期')row.phase='待复核'
    row.order=['逾期','进行中','24 小时内','待复核','紧急','待处理','稍后'].indexOf(row.phase)
    row.key=JSON.stringify([row.job?.id,row.kind,row.at,...row.emails.map(m=>m.id)])
  }
  events.sort((a,b)=>a.order-b.order||a.when-b.when||Number(b.review)-Number(a.review)||a.importance-b.importance)
  news.sort((a,b)=>rank[a.priority]-rank[b.priority]||Date.parse(b.receivedAt)-Date.parse(a.receivedAt))
  return {actions:events.filter(e=>e.phase!=='稍后'),later:events.filter(e=>e.phase==='稍后'),news}
}

// Cross midnight only when the author supplied an exact cutoff. Never
// substitute an older edition for a quiet, missing-source or unreadable one.
function priorEdition(editions,day){
  if(!Array.isArray(editions)||editions.some(e=>e.date===day))return null
  const time=Date.parse(day+'T00:00:00Z')
  if(!Number.isFinite(time))return null
  const previous=new Date(time-86400000).toISOString().slice(0,10)
  const e=editions.find(x=>x.date===previous)
  if(!e?.expires||e.unreadable)return null
  return e
}
function validOvernight(until,now,parts){
  const relative=/今天|今日|今早|今晨|今午|今晚|今夜|昨天|昨日|昨晚|明天|明早|明日|明晚|后天|后日|刚才|稍后|本周|下周|小时后|分钟后|\b(?:today|tonight|tomorrow|yesterday)\b/i
  return /(?:Z|[+-]\d\d:\d\d)$/.test(until)&&Date.parse(until)>now&&!relative.test(parts.join(' '))
}
function overnightCare(editions,day,now){
  const e=priorEdition(editions,day),n=e?.notes?.wellbeing
  if(!n||!e.sections?.some(g=>g.cards.includes('wellbeing')))return null
  const text=[n.title,n.body,n.source,...(n.options||[]).flatMap(o=>[o.label,o.body])]
  return validOvernight(e.expires.wellbeing,now,text)?e:null
}
function overnightLead(editions,day,now,isPending){
  const e=priorEdition(editions,day)
  if(!e)return null
  for(let i=-1;i<(e.items?.length||0);i++){
    const item=i<0?e.summary:e.items[i],until=e.expires[i<0?'summary':'item:'+i]
    if(!item||!validOvernight(until,now,[item.title,item.body,item.source,item.action]))continue
    if(i>=0&&!isPending(e,i))continue
    return {item,until,date:e.date,index:i}
  }
  return null
}
