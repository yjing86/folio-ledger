// Amounts returned by this model are in minor units. Ledger entries are read-only evidence.
const assetDay=86400000
const assetSpan=(from,to)=>Math.round((Date.parse(to)-Date.parse(from))/assetDay)
const assetDate=(date,n)=>new Date(Date.parse(date)+n*assetDay).toISOString().slice(0,10)
const assetLinks=a=>[...a.links,...a.extras.flatMap(e=>e.links),...a.saleLinks]
const assetCurrencies=a=>[a.currency,a.saleCurrency,...a.extras.map(e=>e.currency)].filter(Boolean)
const expenseRoles={accessory:'配件',repair:'维修',cover:'保障服务',installment:'分期本金',finance:'分期费用',other:'其他费用'}
const assetCategories=['手机','电脑与平板','影像','穿戴与音频','外设与存储','智能家居','交通','其他']
function validateAsset(a,iso){
  const money=v=>typeof v==='number'&&v>=0&&v<1e12&&Number.isFinite(v)&&Math.abs(v*100-Math.round(v*100))<.01
  const text=(s,n)=>s==null||typeof s==='string'&&s.length<=n
  const ids=list=>Array.isArray(list)&&list.every(v=>typeof v==='string'&&/^[a-z0-9_-]{1,120}$/i.test(v))
  const code=s=>typeof s==='string'&&/^[A-Z]{3}$/.test(s)
  const rate=r=>!r||/^\d{1,7}(\.\d{1,12})?$/.test(r)&&+r>0&&+r<=1e6
  if(!a||typeof a.id!=='string'||!/^[a-z0-9][a-z0-9-]{0,90}$/.test(a.id)||
    !text(a.name,160)||!a.name?.trim()||!text(a.category,60)||!a.category?.trim()||
    !iso(a.date)||a.date<'1900-01-01'||!money(a.price)||!code(a.currency)||!rate(a.rate)||
    a.end&&(!iso(a.end)||a.end<a.date)||a.warranty&&!iso(a.warranty)||
    !money(a.sale??0)||a.saleCurrency&&!code(a.saleCurrency)||!rate(a.saleRate)||
    !(Number.isFinite(a.target??0)&&(a.target??0)>=0&&(a.target??0)<1e10)||!text(a.finish,48)||!text(a.note,5000)||!text(a.reason,2000)||
    !ids(a.links)||!ids(a.saleLinks)||!ids(a.candidates||[])||!ids(a.saleCandidates||[])||
    a.aliases&&(!Array.isArray(a.aliases)||!a.aliases.every(s=>typeof s==='string'&&s.length<=160))||
    a.tags&&(!Array.isArray(a.tags)||!a.tags.every(s=>text(s,80)))||
    a.photo&&(!text(a.photo,280000)||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(a.photo))||
    !Array.isArray(a.extras)||!a.extras.every(e=>e&&ids(e.candidates||[])&&text(e.name,160)&&e.name?.trim()&&
      (!e.role||Object.hasOwn(expenseRoles,e.role))&&(e.role!=='installment'||e.included===true)&&
      money(e.amount)&&(!e.currency||code(e.currency))&&rate(e.rate)&&(!e.date||iso(e.date))&&ids(e.links)))
    throw Error('请核对设备名称、日期、币种、金额和关联记录。')
  const linked=assetLinks(a)
  if(new Set(linked).size!==linked.length)throw Error('同一笔明细只能关联一次，请检查二次消费。')
  return a
}
const assetBillAllowed=(r,sale)=>r?.状态==='已入账'&&!['历史补充','年度结算'].includes(r.来源)&&
  (sale?r.类型==='收入':['支出','退款'].includes(r.类型))&&Number.isFinite(+r.金额)&&+r.金额>0
function assetModel({today,fx,rows,base}){
  const index=new Map(rows.map(r=>[r.id,r]))
  const day=today()
  const quoteDay=fx.status().q?day:null
  function project(row,code){
    if(!Number(row.金额))return {value:0}
    const exact=fx.quote(row,code)
    if(exact)return exact
    // The general ledger's quote history starts in 2026. For older inventory only,
    // re-express the recorded CNY value at today's reference rate and flag it.
    if(quoteDay&&row.日期<'2026-01-01'){
      const q=fx.quote({...row,折算日期:quoteDay},code)
      if(q)return {...q,estimated:true}
    }
    return null
  }
  // A refund can offset a charge, but it cannot establish a purchase on its
  // own. Keep the links for review even if a later edit removes the charge.
  function evidence(ids,sale,currency,goalCurrency){
    const linked=ids.map(id=>index.get(id))
    const invalid=linked.some(r=>!assetBillAllowed(r,sale))
    function convert(code){
      if(!ids.length||invalid)return {total:null}
      const converted=linked.map(r=>project(r,code))
      if(converted.some(v=>!v))return {total:null}
      const total=converted.reduce((n,c,i)=>n+(linked[i].类型==='退款'?-1:1)*c.value,0)
      return {total,estimated:converted.some(v=>v.estimated)}
    }
    const {total,estimated}=convert(base)
    const native=currency===base?total:convert(currency).total
    const goalTotal=!goalCurrency||goalCurrency===base?total:goalCurrency===currency?native:convert(goalCurrency).total
    // Rate differences can hide an over-refund in the original bill currency.
    const source=linked[0]?.币种
    const original=source&&source!==base&&source!==currency&&linked.every(r=>r?.币种===source)
      ?convert(source).total:null
    const refundIssue=invalid||sale||!ids.length?'':!linked.some(r=>r.类型==='支出')?'缺少对应支出':
      [total,native,goalTotal,original].some(n=>n<0)?'退款超过关联支出':''
    return {linked,invalid,total,native,goalTotal,estimated,refundIssue}
  }
  function evaluate(a){
    const ended=!!a.end&&a.end<=day
    const status=ended?'retired':a.date>day?'future':a.idle?'idle':'active'
    const days=Math.max(0,1+assetSpan(a.date,ended?a.end:day))
    const parts=[]
    function part(kind,name,amount,date,currency,rate,ids,sync,included=false,candidates=[]){
      const goalCurrency=a.target?a.currency:null
      const {linked,invalid,total,native,goalTotal,estimated,refundIssue}=evidence(ids,kind==='sale',currency,goalCurrency)
      const follow=Boolean(sync&&ids.length&&!invalid&&!refundIssue)
      const record={日期:date||a.date,金额:String(amount),币种:currency,汇率:rate||''}
      const q=!date&&kind==='extra'&&currency!==base&&!rate?null:project(record,base)
      const delta=native===null?null:native-Math.round(amount*100)
      const value=follow?total:(q?.value??null)
      const standalone=kind==='buy'&&a.standalone===true&&!ids.length
      const review=!standalone&&(invalid||!!refundIssue||!ids.length||(!follow&&delta!==0)||!!(follow&&total===null))
      const goalValue=goalCurrency&&goalCurrency!==base?(follow?goalTotal:(project(record,goalCurrency)?.value??null)):value
      const receipts=linked.filter(r=>assetBillAllowed(r,kind==='sale')).map(r=>({row:r,quote:project(r,base)}))
      const returns=follow?receipts.filter(({row,quote})=>row.类型==='退款'&&quote&&row.日期>date&&date):[]
      const result={standalone,goalValue,kind,name,amount,date,currency,rate,ids,follow,invalid,refundIssue,included,linked,candidates,
        delta,total,value,native,estimated:follow?!!estimated:!!q?.estimated,review,receipts,returns,quote:q}
      parts.push(result)
      return result
    }
    const buy=part('buy','购入',a.price,a.date,a.currency,a.rate,a.links,a.sync,false,a.candidates)
    const extras=a.extras.map(e=>part('extra',e.name,e.amount,e.date,e.currency||a.currency,e.rate,e.links,e.sync,!!e.included,e.candidates))
    const multiple=buy.receipts.filter(r=>r.row.类型==='支出').length>1
    buy.bundle=multiple
    if(multiple&&!a.bundleVerified)buy.review=true
    for(const [n,p] of extras.entries()){
      p.role=a.extras[n].role||'other'
      p.outside=!!p.date&&(p.date<a.date||ended&&p.date>a.end)
      if(p.outside||!p.date&&!p.follow)p.review=true
    }
    const sale=ended&&(a.sale||a.saleLinks.length)?part('sale','转卖',a.sale||0,a.end,a.saleCurrency||a.currency,a.saleRate,a.saleLinks,a.saleSync,false,a.saleCandidates):null
    // A planned charge is visible in the detail, but does not cost anything yet.
    for(const p of extras)p.future=!!p.date&&p.date>day
    const counted=parts.filter(p=>!p.included&&!p.future)
    const missing=counted.some(p=>p.value===null)
    const invested=missing?null:counted.reduce((n,p)=>p.kind==='sale'?n:n+p.value,0)
    const recovered=sale?sale.value:0
    const cost=missing?null:invested-recovered
    const daily=cost===null||!days?null:cost/days
    // Compare in the original currency and thousandths, independent of the display unit.
    const target=Math.round((a.target||0)*1000)
    const goalCost=counted.some(p=>p.goalValue===null)?null:
      counted.reduce((n,p)=>n+(p.kind==='sale'?-1:1)*p.goalValue,0)
    const required=target&&goalCost!==null?Math.max(1,Math.ceil(goalCost*10/target)):0
    const eta=required&&required<3000000?assetDate(a.date,required-1):null
    const warranty=a.warranty&&!ended?assetSpan(day,a.warranty):null
    const additional=extras.filter(p=>!p.included&&!p.future)
    const additions=additional.some(p=>p.value===null)?null:additional.reduce((n,p)=>n+p.value,0)
    const included=extras.filter(p=>p.included)
    const paidParts=included.filter(p=>p.role==='installment'&&!p.future)
    const paid=paidParts.some(p=>p.value===null)?null:paidParts.reduce((n,p)=>n+p.value,0)
    const excess=buy.value!==null&&included.reduce((n,p)=>n+(p.value||0),0)>buy.value
    const review=parts.some(p=>p.review)||missing||excess
    const estimated=counted.some(p=>p.estimated)
    return {a,status,ended,days,parts,buy,extras,sale,missing,invested,recovered,cost,additions,excess,paid,paidParts,daily,target,required,eta,warranty,review,estimated}
  }
  return {evaluate,index,project,evidence}
}
function assetTotals(items){
  const totals={invested:0,cost:0,recovered:0,daily:0,missing:0,estimated:0,active:0,review:0,priced:0}
  for(const item of items){
    if(item.review)totals.review++
    if(!item.days)continue
    if(item.status==='active')totals.active++
    if(item.missing){totals.missing++;continue}
    totals.priced++
    if(item.estimated)totals.estimated++
    for(const key of ['invested','cost','recovered'])totals[key]+=item[key]
    if(!item.ended)totals.daily+=item.daily
  }
  return totals
}
// An included attachment is a breakdown of the recorded total. Shift the cost
// to its actual day when the date is known, without adding it to the total again.
function costAt(item,date){
  if(date<item.a.date)return 0
  let n=0
  for(const p of item.parts){
    if(p.included){
      if(!p.future&&p.date>date&&p.value!==null&&p.role!=='installment'&&!item.excess)n-=p.value
      continue
    }
    if(p.date>date)continue
    if(p.follow&&p.kind!=='sale'&&p.date){
      // A multi-payment purchase is a single cost. Only its refunds take
      // effect later, so a missing quote next month cannot erase this month.
      for(const {row,quote} of p.receipts){
        if(row.类型==='退款'&&row.日期>date)continue
        if(!quote)return null
        n+=row.类型==='退款'?-quote.value:quote.value
      }
    }else{
      if(p.value===null)return null
      n+=p.kind==='sale'?-p.value:p.value
    }
  }
  return n
}
// Stock at the end of a calendar day. Retired devices keep their lifetime
// average in the detail view, but leave the portfolio on the retirement date.
function assetHolding(item,date){
  const {a}=item
  if(date<a.date||a.end&&date>=a.end)return undefined
  const cost=costAt(item,date)
  return cost===null?null:cost/(assetSpan(a.date,date)+1)
}
function assetDailyAt(items,date){
  let owned=0,missing=0,subtotal=0
  for(const item of items){
    const value=assetHolding(item,date)
    if(value===undefined)continue
    owned++
    if(value===null)missing++
    else subtotal+=value
  }
  return {date,owned,missing,subtotal,value:missing?null:subtotal}
}
function assetEvents(items,end){
  const events=new Map()
  function add(item,date,label){
    if(!date||date<item.a.date||date>end||item.a.end&&date>item.a.end)return
    if(!events.has(date))events.set(date,[])
    events.get(date).push({id:item.a.id,name:item.a.name,label})
  }
  for(const item of items){
    add(item,item.a.date,'购入')
    add(item,item.a.end,item.sale?'转卖':'退役')
    for(const p of item.parts){
      if(p.kind==='extra'&&p.role!=='installment'&&!(p.included&&item.excess))add(item,p.date,expenseRoles[p.role])
      for(const {row} of p.returns)add(item,row.日期,'退款')
    }
  }
  return events
}
function assetDailyTimeline(items,end,span=90){
  const first=items.map(i=>i.a.date).sort()[0]
  if(!first||first>end)return []
  const days=span?Math.min(span,assetSpan(first,end)):assetSpan(first,end)
  const start=assetDate(end,-days),events=assetEvents(items,end)
  const dates=new Set([start,end])
  // Bound SVG size for long histories. Keep every change and both sides of
  // a jump even if the surrounding quiet days are sampled less frequently.
  const step=Math.max(1,Math.ceil(days/730))
  for(let n=step;n<days;n+=step)dates.add(assetDate(start,n))
  for(const date of events.keys())if(date>=start){
    dates.add(date)
    if(date>start)dates.add(assetDate(date,-1))
  }
  return [...dates].sort().map(date=>({...assetDailyAt(items,date),events:events.get(date)||[]}))
}
function assetTimeline(items,end){
  const start=items.filter(i=>i.days&&!i.missing).map(i=>i.a.date).sort()[0]||end
  const dates=new Set([start,end])
  for(const i of items)if(!i.missing&&i.days){
    for(const p of i.parts){
      if(p.date&&p.date>=start&&p.date<=end)dates.add(p.date)
      for(const {row} of p.returns)if(row.日期>=start&&row.日期<=end)dates.add(row.日期)
    }
  }
  return [...dates].sort().map(date=>({date,value:items.reduce((n,i)=>n+(costAt(i,date)||0),0)}))
}
