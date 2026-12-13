// USD 基准牌价。只请求公开报价，原始流水和交叉换算留在本地。
function createRateService({initial,today,iso,cents,notify}){
  const codes=new Set(('USD CNY HKD EUR GBP CAD JPY SGD KRW AUD NZD CHF TWD MOP THB MYR INR IDR PHP VND AED MXN BRL DKK NOK SEK PLN CZK HUF ILS TRY ZAR ISK RON BGN').split(' '))
  const key='finance-quotes-v1', table=new Map(), attempts=new Map()
  const clock=new Intl.DateTimeFormat('zh-CN',{timeZone:config.book,hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  const scale=1000000000000n, interval=300000
  const decimal=s=>{
    const [whole,frac='']=String(s).split('.')
    return BigInt(whole)*scale+BigInt(frac.slice(0,12).padEnd(12,'0'))+BigInt(frac[12]>='5'?1:0)
  }
  const string=v=>String(v/scale)+('.'+String(v%scale).padStart(12,'0')).replace(/0+$/,'').replace(/\.$/,'')
  const validRate=v=>/^\d{1,7}(\.\d{1,12})?$/.test(v)&&+v>0&&+v<=1e6
  let busy=false,offline=false,unsaved=false
  function put(day,q){
    if(!q||!iso(day)||!iso(q.date)||day<q.date||Date.parse(day)-Date.parse(q.date)>7*86400000||
        !['Coinbase','Frankfurter'].includes(q.source)||q.source==='Coinbase'&&day!==q.date||
        !Number.isSafeInteger(q.time)||q.time<=0||q.time>Date.now()+60000)return false
    const prev=table.get(day)
    if(prev&&(q.source!==prev.source?prev.source==='Coinbase':prev.date>q.date||prev.date===q.date&&prev.time>=q.time))return false
    const rates={USD:'1'}
    for(const [code,value] of Object.entries(q.rates||{})){
      if(code==='USD'||!codes.has(code)||!/^\d{1,7}(\.\d{1,30})?$/.test(value)||+value>1e6)continue
      const n=decimal(value)
      if(n>0n)rates[code]=string(n)
    }
    if(!rates.CNY)return false
    table.set(day,{date:q.date,source:q.source,time:q.time,rates})
    return true
  }
  function ingest(data){
    let changed=false
    for(const [day,q] of Object.entries(data||{}))if(put(day,q))changed=true
    return changed
  }
  function read(){
    try{return ingest(JSON.parse(bookStore.getItem(key)||'{}'))}catch{return false}
  }
  ingest(initial);read()
  function persist(){
    try{
      read()
      bookStore.setItem(key,JSON.stringify(Object.fromEntries(table)))
      unsaved=false
    }catch{unsaved=true}
  }
  function quote(r,to='CNY'){
    const from=r.币种,day=r.折算日期||r.日期
    if(!from||!day||!r.金额||!Number.isSafeInteger(cents(r)))return null
    if(from===to)return {value:cents(r),rate:'1',source:'原币',date:day}
    if(day>today())return null
    const q=table.get(day)
    const manual=from!=='CNY'&&validRate(r.汇率)
    let num,den
    if(manual&&to==='CNY'){
      num=decimal(r.汇率);den=scale
    }else{
      if(!q?.rates[to]||!(manual?q.rates.CNY:q.rates[from]))return null
      num=decimal(q.rates[to]);den=decimal(manual?q.rates.CNY:q.rates[from])
      if(manual){num*=decimal(r.汇率);den*=scale}
    }
    // 正数金额逐笔四舍五入至分。退款和支出符号由报表统一处理。
    const value=Number((BigInt(cents(r))*num+den/2n)/den)
    if(!Number.isSafeInteger(value))return null
    const ratio=string((num*scale+den/2n)/den)
    if(manual&&to==='CNY')return {value,rate:ratio,date:day,source:'手填'}
    return {value,rate:ratio,date:q.date,source:(manual?'手填 × ':'')+q.source,time:q.time}
  }
  const label=q=>q.source+' · '+q.date+(q.source.endsWith('Coinbase')?' '+clock.format(q.time)+' 获取':'')
  async function json(url){
    const controller=new AbortController()
    const timer=setTimeout(()=>controller.abort(),8500)
    try{
      const res=await fetch(url,{cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal})
      if(!res.ok)throw Error('汇率暂不可用')
      return await res.json()
    }finally{clearTimeout(timer)}
  }
  // 请求地址与交易、筛选条件无关。只按上海自然日从公开表中匹配。
  async function daily(day,history){
    const endpoint=history?'2026-01-01..':'latest'
    const data=await json('https://api.frankfurter.dev/v1/'+endpoint+'?base=USD')
    if(data.base!=='USD'||(data.amount??1)!==1)throw Error('报价币种错误')
    const time=Date.now(),source='Frankfurter'
    if(!history)return put(day,{date:data.date,source,time,rates:data.rates})
    const map=data.rates,dates=Object.keys(map).filter(iso).sort()
    let changed=false,i=0
    for(let stamp=Date.parse('2026-01-01');stamp<Date.parse(day);stamp+=86400000){
      const d=new Date(stamp).toISOString().slice(0,10)
      while(i<dates.length&&dates[i]<=d)i++
      const date=dates[i-1],old=table.get(d)
      if(date&&(!old||old.date<date)&&put(d,{date,source,time,rates:map[date]}))changed=true
    }
    return changed
  }
  async function live(day){
    try{
      const {data}=await json('https://api.coinbase.com/v2/exchange-rates?currency=USD')
      if(day!==today())return false
      if(data.currency!=='USD'||!put(day,{date:day,source:'Coinbase',time:Date.now(),rates:data.rates}))throw Error()
      offline=false
      return true
    }catch{
      offline=true
      if(!table.has(day)||table.get(day).source!=='Coinbase')return daily(day,false)
      return false
    }
  }
  async function sync(force=false){
    if(busy)return
    const day=today(),now=Date.now()
    if(!force&&now-(attempts.get(day)||0)<interval)return
    const yesterday=new Date(Date.parse(day)-86400000).toISOString().slice(0,10)
    const history=day>'2026-01-01'&&(force||!attempts.has(day)||!table.has(yesterday)||!table.has('2026-01-01'))
    busy=true
    attempts.set(day,now)
    notify(false)
    try{
      const [latest,past]=await Promise.allSettled([live(day),history&&daily(day,true)])
      const changed=Boolean(latest.value||past.value)
      if(changed)persist()
      busy=false
      notify(changed)
    }finally{busy=false}
  }
  return {quote,label,sync,validRate,clock,read,key,ingest,persist,
    snapshot:()=>Object.fromEntries(table),
    status:()=>({q:table.get(today()),busy,offline,unsaved})}
}
