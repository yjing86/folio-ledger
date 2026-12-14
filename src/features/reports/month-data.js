// Keep the one-month interface for callers that need a single prior period.
function monthData(options){
  const {periods,count,incomplete,...result}=monthAverage({...options,count:1})
  return result
}

// Dates are ledger calendar days. UTC arithmetic keeps the host time zone out of comparisons.
function monthAverage({period,today,rows,missing=[],bucket,signed,categoryGroup,flow,count=12}){
  if(!Number.isInteger(count)||count<1)throw new RangeError('比较月份数须为正整数')
  const currentMonth=today.slice(0,7)
  const partial=period===currentMonth
  const cutoff=partial?Number(today.slice(-2)):period<currentMonth?31:0
  const end=new Date(period+'-01T00:00:00Z')
  end.setUTCMonth(end.getUTCMonth()+1,0)
  const windows=new Map()
  for(let i=0;i<=count;i++){
    const key=end.toISOString().slice(0,7)
    const days=Math.min(cutoff,end.getUTCDate())
    windows.set(key,{key,days,rows:[],missing:0})
    end.setUTCDate(0)
  }
  // Scan the ledger once, even when comparing a full year of baseline months.
  function windowFor(row){
    if(row.日期.length!==10)return
    const slot=windows.get(row.日期.slice(0,7))
    const day=Number(row.日期.slice(-2))
    if(slot&&day>=1&&day<=slot.days)return slot
  }
  for(const row of rows)windowFor(row)?.rows.push(row)
  for(const row of missing){
    const slot=windowFor(row)
    if(slot)slot.missing++
  }

  function summarize({key,days,rows,missing}){
    const series=Array(days).fill(0)
    const groups=new Map()
    for(const row of rows){
      if(bucket(row)!=='expense')continue
      const net=-signed(row)
      const name=categoryGroup(row)
      groups.set(name,(groups.get(name)||0)+net)
      series[Number(row.日期.slice(-2))-1]+=net
    }
    for(let i=1;i<days;i++)series[i]+=series[i-1]
    const totals={...flow(rows),rows,missing}
    const comparable=!missing&&rows.some(r=>bucket(r)!=='transfer')
    return {key,totals,series,groups,comparable}
  }

  const [selected,...baseline]=Array.from(windows.values(),summarize)
  baseline.reverse()
  const periods=baseline.map(m=>m.key)
  const incomplete=baseline.filter(m=>!m.comparable).map(m=>m.key)
  const canCompare=selected.comparable&&!incomplete.length
  const priorDays=Math.max(...baseline.map(m=>m.series.length))
  const sum=read=>baseline.reduce((total,m)=>total+read(m),0)
  // Round once, after summing integer cents. Handle negative half-cent values symmetrically.
  const average=read=>{
    const total=sum(read)
    return Math.sign(total)*Math.round(Math.abs(total)/count)||0
  }
  const prior={rows:baseline.flatMap(m=>m.totals.rows),missing:sum(m=>m.totals.missing)}
  for(const key of ['income','expense','investment','net','transfer']){
    prior[key]=average(m=>m.totals[key])
  }
  // Once a shorter month ends, its last cumulative balance stays in the average.
  const priorSeries=Array.from({length:priorDays},(_,day)=>average(m=>m.series[day]??m.series.at(-1)))
  const names=new Set(selected.groups.keys())
  if(canCompare)for(const m of baseline)for(const name of m.groups.keys())names.add(name)
  const changes=Array.from(names,name=>{
    const value=selected.groups.get(name)??0
    const before=canCompare?average(m=>m.groups.get(name)??0):null
    return {name,value,before,delta:canCompare?value-before:null}
  }).sort((a,b)=>canCompare?Math.abs(b.delta)-Math.abs(a.delta)||b.value-a.value:b.value-a.value)
  return {period,previous:periods.at(-1),days:selected.series.length,priorDays,current:selected.totals,prior,
    canCompare,partial,changes,series:{current:selected.series,prior:priorSeries},periods,count,incomplete}
}
