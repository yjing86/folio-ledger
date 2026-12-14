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
