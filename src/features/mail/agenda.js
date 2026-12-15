// Date-only appointments have an exclusive end in Beijing. Deadlines
// stay actionable through the end of the named day, regardless of device zone.
function agendaState(at, end, now=Date.now()){
  const millis=(text,midnight)=>text?.length===10
    ?Date.parse(text+(midnight?'T00:00:00+08:00':'T23:59:59.999+08:00'))
    :Date.parse(text)
  const start=millis(at,!!end)
  if(!Number.isFinite(start))return 'past'
  if(end&&start<=now)return now<millis(end,true)?'live':'past'
  return start>=now?'next':'past'
}

// Resolve a local reading on the event date, independent of the Mac's clock.
// A skipped hour yields no choices. A repeated hour yields two, in UTC order.
function calendarChoices(day,time,zone){
  if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))return []
  const value=day+'T'+time
  const pivot=Date.parse(value+'Z')
  const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hourCycle:'h23',
    year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})
  const wall=ms=>{
    const p=Object.fromEntries(fmt.formatToParts(ms).map(v=>[v.type,v.value]))
    return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute
  }
  const offsets=new Set([-36,0,36].map(hours=>{
    const sample=pivot+hours*3600000
    return (Date.parse(wall(sample)+'Z')-sample)/60000
  }))
  const pad=n=>String(n).padStart(2,'0')
  return [...offsets].filter(n=>wall(pivot-n*60000)===value).sort((a,b)=>b-a).map(n=>{
    const offset=(n<0?'-':'+')+pad(Math.floor(Math.abs(n)/60))+':'+pad(Math.abs(n)%60)
    return {offset,instant:pivot-n*60000}
  })
}
