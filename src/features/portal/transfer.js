// One opt-in transfer between the original file URL and this browser's loopback origin.
// Never enumerate values outside the finance allowlist, even on a shared origin.
const portalTransfer=(()=>{
  const labels=new Map([
    ['finance-ledger-v2','明细与年度结算'],['folio-devices-v1','设备与附加费用'],
    ['finance-us-plan-v1','开卡计划'],['finance-quotes-v1','历史汇率'],
    ['finance-mode','显示偏好'],['finance-view','显示偏好'],['folio-device-view','显示偏好'],
    ['finance-ledger-sort-v1','显示偏好'],['finance-insights-reviewed-v1','建议处理记录']
  ])
  const prefix=config.demo?'folio-demo:':''
  const format='folio-finance-browser-v1'
  const maxBytes=16*1024*1024
  const isMonth=v=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v)&&v>='1900-01'
  const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&
    Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v
  const record=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
  const flag=v=>v===undefined||typeof v==='boolean'
  const numeric=v=>v===null||Number.isFinite(v)
  const memo=v=>v===undefined||typeof v==='string'&&v.length<=5000
  /* @include features/card-planner/backup.js */
  function group(key){
    if(labels.has(key))return labels.get(key)
    if(/^finance-scenario-v1:(ALL-)?[A-Z]{3}$/.test(key))return '收支试算'
    if(/^finance-points-v1:[a-zA-Z0-9_-]+$/.test(key))return '积分更新'
    const task=/^finance-v1:(\d{4}-\d{2}):(年费|月费|还款):(.+)$/.exec(key)
    if(task&&isMonth(task[1])&&tasks.some(t=>t[0]===task[2]&&String(t[1])===task[3]))return '费用与还款检查'
    if(key.startsWith('waiver:')&&tasks.some(t=>t[0]==='年费'&&'waiver:'+t[1]===key))return '免年费设置'
    return ''
  }
  function ensure(condition){
    if(!condition)throw Error('文件中的财务记录格式有误，或与当前账本不匹配。')
  }
  function parse(text){
    return JSON.parse(text,(key,value)=>{
      ensure(!['__proto__','prototype','constructor'].includes(key))
      return value
    })
  }
  function validQuote([day,q]){
    return date(day)&&record(q)&&date(q.date)&&day>=q.date&&Date.parse(day)-Date.parse(q.date)<=604800000&&
      (q.source==='Frankfurter'||q.source==='Coinbase'&&day===q.date)&&Number.isSafeInteger(q.time)&&q.time>0&&
      record(q.rates)&&q.rates.CNY&&Object.entries(q.rates).every(([code,n])=>/^[A-Z]{3}$/.test(code)&&
        /^\d{1,7}(\.\d{1,30})?$/.test(n)&&+n>0&&+n<=1e6)
  }
  function decode(key,raw){
    ensure(typeof raw==='string')
    if(key==='finance-mode'){ensure(['light','dark','auto'].includes(raw));return raw}
    if(key==='finance-view'){ensure(['gallery','grid'].includes(raw));return raw}
    const v=parse(raw)
    if(key==='finance-ledger-v2'||key==='folio-devices-v1'){
      ensure(Array.isArray(v)&&v.every(x=>record(x)&&typeof x.id==='string')&&new Set(v.map(x=>x.id)).size===v.length)
      if(key==='finance-ledger-v2'){
        // Use the ledger's own validator to omit retired IDs without losing unrelated edits.
        return finance.validateImport(v)
      }
      ensure(v.every(x=>/^[a-z0-9][a-z0-9-]{0,90}$/.test(x.id)&&(x.patch===null||record(x.patch))&&
        (x.known===undefined||Number.isInteger(x.known)&&x.known>=0)))
      finance.previewDevices(v)
    }else if(key==='finance-us-plan-v1'){
      const packet=plannerBackup(v,config.demo,'')
      return readPlannerBackup(packet,config.demo,{wish:1,applied:1,opened:1,later:1,declined:1})
    }else if(key==='finance-quotes-v1'){
      ensure(record(v)&&Object.entries(v).every(validQuote))
    }else if(key==='finance-insights-reviewed-v1'){
      ensure(Array.isArray(v)&&v.length<=150&&v.every(id=>typeof id==='string'&&/^[a-f0-9]{1,8}$/.test(id)))
    }else if(key==='folio-device-view'){
      ensure(record(v)&&/^[A-Z]{3}$/.test(v.base)&&['grid','list'].includes(v.mode)&&
        ['daily','recent','expensive','days','warranty','name'].includes(v.sort))
    }else if(key==='finance-ledger-sort-v1'){
      const keys='date amount month year group category merchant kind currency channel source status'.split(' ')
      ensure(Array.isArray(v)&&v.length<=keys.length&&v.every(r=>record(r)&&keys.includes(r.key)&&['asc','desc'].includes(r.dir)))
    }else if(key.startsWith('finance-scenario-v1:')){
      ensure(record(v)&&typeof v.income==='string'&&(v.income===''||Number.isFinite(Number(v.income)))&&
        typeof v.rate==='string'&&Number(v.rate)>=0&&Number(v.rate)<=50)
    }else if(key.startsWith('finance-v1:')){
      ensure(record(v)&&typeof v.done==='boolean'&&flag(v.manual)&&memo(v.note)&&(!v.date||date(v.date)))
    }else if(key.startsWith('waiver:')){
      ensure(record(v)&&Object.entries(v).every(([key,value])=>isMonth(key)&&typeof value==='boolean'))
    }else if(key.startsWith('finance-points-v1:')){
      ensure(record(v)&&date(v.updated)&&numeric(v.balance)&&memo(v.memo)&&Array.isArray(v.lots)&&
        v.lots.every(b=>record(b)&&date(b.date)&&numeric(b.amount??null)&&flag(b.done)&&flag(b.estimate)&&memo(b.source)&&memo(b.basis)))
    }else ensure(false)
    return v
  }
  function snapshot(){
    const entries=[]
    const storage=window.localStorage
    for(let i=0;i<storage.length;i++){
      const full=storage.key(i)
      if(!full?.startsWith(prefix))continue
      const key=full.slice(prefix.length)
      if(!group(key))continue
      const raw=bookStore.getItem(key)
      decode(key,raw)
      entries.push({key,raw})
    }
    return {format,demo:config.demo,created:new Date().toISOString(),entries}
  }
  function preview(packet){
    if(packet?.format!==format||!Array.isArray(packet.entries))throw Error('请选择从「浏览器备份与迁移」导出的 JSON 文件。')
    if(packet.demo!==config.demo)throw Error('个人版与演示版不能互相导入。')
    ensure(typeof packet.created==='string'&&Number.isFinite(Date.parse(packet.created)))
    const plan=[],totals=new Map(),seen=new Set()
    for(const {key,raw} of packet.entries){
      ensure(typeof key==='string'&&group(key)&&!seen.has(key))
      seen.add(key)
      const label=group(key)
      const from=decode(key,raw)
      const before=bookStore.getItem(key)
      const local=before===null?null:decode(key,before)
      let next=raw,count=1,added=local===null?1:0
      if(key==='finance-ledger-v2'||key==='folio-devices-v1'){
        const ids=new Set((local||[]).map(r=>r.id))
        const fresh=from.filter(r=>!ids.has(r.id))
        count=from.length
        added=fresh.length
        const merged=[...(local||[]),...fresh]
        if(key==='folio-devices-v1')finance.previewDevices(merged)
        next=JSON.stringify(merged)
      }else if(key==='finance-quotes-v1'||key.startsWith('waiver:')){
        const days=Object.keys(from)
        count=days.length
        added=days.filter(day=>!Object.hasOwn(local||{},day)).length
        next=JSON.stringify({...from,...local})
      }
      if(added)plan.push({key,before,next})
      const line=totals.get(label)||{added:0,kept:0}
      line.added+=added
      line.kept+=count-added
      totals.set(label,line)
    }
    return {plan,totals}
  }
  function apply(plan){
    const writes=[]
    try{
      for(const item of plan){
        const {key,before,next}=item
        if(bookStore.getItem(key)!==before)throw Error('changed')
        bookStore.setItem(key,next)
        writes.push(item)
      }
    }catch(err){
      for(const {key,before,next} of writes.reverse()){
        if(bookStore.getItem(key)!==next)continue
        if(before===null)window.localStorage.removeItem(prefix+key)
        else bookStore.setItem(key,before)
      }
      throw Error(err.message==='changed'?'预览后本机记录已更新，请重新选择迁移包。':'写入失败，已撤回本次更改。请检查浏览器存储权限和可用空间。')
    }
  }
  function open(){
    const d=document.createElement('dialog')
    d.className='portal-transfer'
    d.setAttribute('aria-labelledby','ptx-title')
    d.innerHTML=`<div class="ptx-head"><h2 id="ptx-title">浏览器备份与迁移</h2><button type="button" data-exit aria-label="关闭">×</button></div>
      <p>在当前浏览器导出备份，或选择已有文件预览后再导入。从旧版迁移时，请先用原浏览器打开本地 index.html 导出，再回到 Orbit 导入。</p>
      <div class="ptx-actions"><button type="button" data-backup>导出迁移包</button>
        <button type="button" data-choose>选择迁移包</button><input type="file" accept=".json,application/json" hidden></div>
      <section hidden><h3>导入预览</h3><table><thead><tr><th>财务内容</th><th>将补入</th><th>保留本机</th></tr></thead><tbody></tbody></table>
        <p>相同编号的明细和设备沿用本机版本。汇率与免年费设置按日期补入，其余设置按整项保留。</p>
        <button type="button" data-apply>确认补入并刷新</button></section>
      <p class="ptx-status" role="status"></p>
      <small>仅迁移此浏览器保存的财务修改和偏好，不含健康档案或原始账本。文件含私人信息，请妥善保管。</small>`
    document.body.append(d)
    const find=sel=>d.querySelector(sel)
    const file=find('input'), section=find('section'),status=find('[role=status]'),confirm=find('[data-apply]')
    const close=()=>d.close()
    d.onclose=()=>d.remove()
    find('[data-exit]').onclick=close
    find(location.protocol==='file:'?'[data-backup]':'[data-choose]').className='ptx-main'
    function message(value,error=false){
      status.classList.toggle('ptx-error',error)
      status.textContent=value
    }
    function reset(){
      section.hidden=true
      confirm.onclick=null
      message('')
    }
    find('[data-backup]').onclick=()=>{
      reset()
      try{
        const source=snapshot()
        if(!source.entries.length)return message('当前浏览器没有保存过财务修改或偏好，可以直接关闭。')
        const blob=new Blob([JSON.stringify(source)],{type:'application/json'})
        ensure(blob.size<=maxBytes)
        const a=document.createElement('a')
        a.href=URL.createObjectURL(blob)
        a.download='folio-'+(config.demo?'demo-':'')+'browser-'+today()+'.json'
        d.append(a)
        a.click()
        a.remove()
        setTimeout(()=>URL.revokeObjectURL(a.href),10000)
        message('已生成迁移包。请在下载目录确认文件。')
      }catch{message('无法导出，请核对本机记录和浏览器存储权限。',true)}
    }
    find('[data-choose]').onclick=()=>{reset();file.click()}
    file.onchange=async()=>{
      const chosen=file.files[0]
      file.value=''
      if(!chosen)return
      try{
        if(chosen.size>maxBytes)throw Error('文件过大，请选择 16 MB 以内的迁移包。')
        const packet=parse(await chosen.text())
        const {plan,totals}=preview(packet)
        if(!d.open)return
        find('h3').textContent='导入预览 · '+new Date(packet.created).toLocaleString('zh-CN',{dateStyle:'medium',timeStyle:'short'})
        const body=find('tbody')
        body.replaceChildren()
        for(const [label,{added,kept}] of totals){
          const row=body.insertRow()
          for(const text of [label,added,kept])row.insertCell().textContent=text
        }
        section.hidden=false
        confirm.hidden=!plan.length
        if(!plan.length)message('没有需要补入的项目。当前浏览器数据保持不变。')
        confirm.onclick=()=>{
          try{apply(plan);close();location.reload()}
          catch(e){reset();message(e.message,true)}
        }
      }catch(e){message(e instanceof SyntaxError?'无法读取 JSON 文件，请检查迁移包。':e.message,true)}
    }
    d.showModal()
  }
  return {open}
})()
