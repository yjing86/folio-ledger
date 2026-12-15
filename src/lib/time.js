// 日历日保留当地含义，只有在需要绝对时间（例如导出日历）时才转换成 UTC。
const {today,zoneName,zoneDayKey,zonedMillis,registerZone,systemZone,wallTime} = (() => {
  const labels = {
    'Asia/Shanghai':'北京','Asia/Hong_Kong':'香港','Asia/Seoul':'首尔',
    'America/Los_Angeles':'洛杉矶','America/New_York':'纽约','America/Chicago':'芝加哥',
    'America/Denver':'丹佛','Europe/London':'伦敦','Asia/Tokyo':'东京','UTC':'UTC'
  }
  const zoneName = zone => labels[zone] || zone.split('/').at(-1).replaceAll('_',' ')
  const clocks = new Map()
  function registerZone(zone){
    if(!clocks.has(zone)){
      const formatter = new Intl.DateTimeFormat('en-GB',{
        timeZone:zone,calendar:'gregory',numberingSystem:'latn',hourCycle:'h23',
        year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'
      })
      clocks.set(zone,{formatter})
    }
    return zone
  }
  // 同一分钟的重复查询复用结果，包括总览按笔筛选时的调用。
  function wall(zone,instant){
    const entry=clocks.get(registerZone(zone))
    const minute=Math.floor(+instant/60000)
    if(entry.minute!==minute){
      const fields=Object.fromEntries(entry.formatter.formatToParts(instant).map(t=>[t.type,t.value]))
      entry.date=fields.year+'-'+fields.month+'-'+fields.day
      entry.time=fields.hour+':'+fields.minute
      entry.minute=minute
    }
    return entry
  }
  const today=(zone=config.book,instant=new Date())=>wall(zone,instant).date
  // The dashboard follows the device. Account days and ledger periods retain their own zone.
  const systemZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'
  const wallTime=(instant,zone=systemZone())=>wall(zone,instant).time
  function nameDeviceZone(zone){
    if(Object.hasOwn(labels,zone))return
    // Resolve only the current zone, never all options in the calendar picker.
    const name=new Intl.DateTimeFormat('zh-CN',{timeZone:zone,timeZoneName:'longGeneric'})
      .formatToParts(new Date()).find(p=>p.type==='timeZoneName')?.value
    if(name?.endsWith('时间'))labels[zone]=name.replace(/(?:标准)?时间$/,'')
  }
  // 通过目标日期在当地的实际偏移量定位上午 9 点，支持夏令时及半小时时区。
  function zonedMillis(date,zone,hour=9){
    const target=Date.parse(date+'T00:00:00Z')+hour*3600000
    let guess=target
    for(let i=0;i<4;i++){
      const value=wall(zone,guess)
      const delta=target-Date.parse(value.date+'T'+value.time+':00Z')
      if(!delta)return guess
      guess+=delta
    }
    throw new RangeError('当地时间不存在，请核对日期和时区')
  }
  const places=['Asia/Shanghai','Asia/Hong_Kong','America/Los_Angeles','America/New_York']
  for(const zone of new Set([...places,config.book,config.us]))registerZone(zone)
  const zoneDayKey=(instant=new Date())=>Array.from(clocks.keys(),z=>today(z,instant)).join('|')
  const clockText=document.getElementById('clockText'), world=document.getElementById('worldTimes')
  function draw(){
    const instant=new Date()
    const device=systemZone()
    nameDeviceZone(device)
    if(clockText)clockText.textContent=zoneName(device)+' '+wallTime(instant,device)
    if(!world)return
    const list=[...new Set([device,config.book,config.us,...places])]
    world.replaceChildren(...list.map(zone=>{
      const row=document.createElement('div'), city=document.createElement('span'), time=document.createElement('time')
      const stamp=wall(zone,instant)
      city.textContent=zoneName(zone)+(zone===device?' · 本机':'')
      city.title=zone
      time.textContent=stamp.date.slice(5).replace('-','/')+' '+stamp.time
      time.dateTime=instant.toISOString()
      row.append(city,time)
      return row
    }))
  }
  let timer
  function sync(){
    clearTimeout(timer)
    if(document.hidden)return
    draw()
    timer=setTimeout(sync,60025-Date.now()%60000)
  }
  sync()
  document.addEventListener('visibilitychange',sync)
  window.addEventListener('pageshow',sync)
  window.addEventListener('focus',sync)
  return {today,zoneName,zoneDayKey,zonedMillis,registerZone,systemZone,wallTime}
})()
