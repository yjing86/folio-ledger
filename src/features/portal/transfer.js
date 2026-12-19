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
  const interrupted='finance-migration-active'
  const clearMarker=()=>window.localStorage.removeItem(prefix+interrupted)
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
    const task=/^finance-v1:(\d{4}-\d{2}):(年费|月费|还款|返现选类):(.+)$/.exec(key)
    if(task&&isMonth(task[1])&&tasks.some(t=>t[0]===task[2]&&String(t[1])===task[3]))return task[2]==='返现选类'?'返现选类':'费用与还款检查'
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
    if(key==='finance-us-plan-v1'){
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
  // Recognise the old reminder namespace even after an account leaves the
  // catalog. These entries can be archived but never restored to another card.
  function former(key){
    const match=/^finance-v1:(\d{4}-\d{2}):(年费|月费|还款|返现选类):([^:]{1,128})$/.exec(key)
    const suffix=/^(?:\d{4}(?: \/ \d{4})*|orbit-[a-z0-9][a-z0-9_-]{0,47})$/
    if(match&&isMonth(match[1])&&(suffix.test(match[3])||
      match[2]==='还款'&&/^[\p{L}\p{N}_. -]+\.(png|jpe?g|webp|svg|avif)$/iu.test(match[3])))return true
    return key.startsWith('waiver:')&&suffix.test(key.slice(7))
  }
  function backup(entries){
    return {format,demo:config.demo,created:new Date().toISOString(),entries}
  }
  function snapshot(){
    const entries=[]
    const storage=window.localStorage
    for(let i=0;i<storage.length;i++){
      const full=storage.key(i)
      if(!full?.startsWith(prefix))continue
      const key=full.slice(prefix.length)
      if(!group(key)&&!former(key))continue
      const raw=bookStore.getItem(key)
      if(raw===null)throw Error('导出时本机记录已更新，请重试。')
      entries.push({key,raw})
    }
    return backup(entries)
  }
  function identical(a,b){
    if(a===b)return true
    if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
    const keys=Object.keys(a)
    return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&identical(a[k],b[k]))
  }
  function counts(items){
    const seen=new Map()
    for(const id of items)seen.set(id,(seen.get(id)||0)+1)
    return seen
  }
  function device(row){
    ensure(/^[a-z0-9][a-z0-9-]{0,90}$/.test(row.id)&&(row.patch===null||record(row.patch))&&
      (row.known===undefined||Number.isInteger(row.known)&&row.known>=0))
    return row
  }
  // Compare on validated values, but preserve the original local objects,
  // including unrecognised metadata and previously retired ledger IDs.
  function mergeRows(key,raw,before,mark){
    const ledger=key==='finance-ledger-v2'
    const local=before===null?[]:parse(before),incoming=parse(raw)
    ensure(Array.isArray(local)&&Array.isArray(incoming))
    const ids=new Map()
    for(const row of local){
      ensure(record(row)&&typeof row.id==='string'&&!ids.has(row.id))
      ids.set(row.id,ledger?finance.validateImport([row])[0]||row:device(row))
    }
    if(!ledger)finance.previewDevices(local)
    const repeats=counts(incoming.map(row=>row?.id))
    const fresh=[]
    incoming.forEach((row,i)=>{
      const pos='第 '+(i+1)+' 行'
      if(!record(row)||typeof row.id!=='string')return mark('skipped','编号无效',pos)
      if(repeats.get(row.id)>1)return mark('skipped','包内编号重复',pos)
      try{
        const valid=ledger?finance.validateImport([row])[0]:device(row)
        if(!valid)return mark('skipped','原流水已停用',pos)
        if(ids.has(row.id))return mark(identical(valid,ids.get(row.id))?'repeat':'conflict','',pos)
        fresh.push(valid)
      }catch{mark('skipped','记录无效或原始来源不匹配',pos)}
    })
    if(!fresh.length)return
    const merged=local.concat(fresh)
    // Device edits may transfer a link between devices. Validate the complete
    // group so an invalid assignment never imports just one side of the move.
    if(!ledger){
      try{finance.previewDevices(merged)}
      catch{return mark('skipped','设备信息或关联流水冲突，整组新增设备需复核','',fresh.length)}
    }
    mark('added','','',fresh.length)
    return JSON.stringify(merged)
  }
  function mergeDates(key,raw,before,mark){
    const incoming=parse(raw),local=before===null?{}:decode(key,before)
    ensure(record(incoming))
    for(const [stamp,value] of Object.entries(incoming)){
      const valid=key==='finance-quotes-v1'?validQuote([stamp,value]):isMonth(stamp)&&typeof value==='boolean'
      if(!valid){mark('skipped','日期或数值无效');continue}
      if(Object.hasOwn(local,stamp))mark(identical(local[stamp],value)?'repeat':'conflict','',stamp)
      else{local[stamp]=value;mark('added')}
    }
    return JSON.stringify(local)
  }
  function preview(packet,exporting=false){
    if(packet?.format!==format||!Array.isArray(packet.entries))throw Error('请选择从「浏览器备份与迁移」导出的 JSON 文件。')
    if(packet.demo!==config.demo)throw Error('个人版与演示版不能互相导入。')
    ensure(typeof packet.created==='string'&&Number.isFinite(Date.parse(packet.created)))
    const plan=[],totals=new Map(),review=[],examples=[]
    const keys=counts(packet.entries.map(row=>row?.key))
    let added=0,issues=0
    packet.entries.forEach((entry,index)=>{
      const {key,raw}=entry||{}
      const name=typeof key==='string'&&group(key)
      const archived=!name&&typeof key==='string'&&former(key)
      const label=name||(archived?'旧账户':'不支持的项目')
      const line=totals.get(label)||{added:0,repeat:0,conflict:0,skipped:0}
      totals.set(label,line)
      const previous=issues
      function mark(kind,reason='',pos='',n=1){
        line[kind]+=n
        if(kind==='added')added+=n
        if(kind!=='skipped'&&kind!=='conflict')return
        issues+=n
        if(examples.length<10)examples.push(['第 '+(index+1)+' 项',label,pos,reason||'已有不同内容，保留本机'].filter(Boolean).join(' · '))
      }
      if(!name&&!archived){mark('skipped','超出财务迁移范围');return}
      if(typeof raw!=='string'){mark('skipped','缺少有效原文');return}
      if(archived)mark('skipped','当前卡包没有此账户')
      else if(keys.get(key)>1)mark('skipped','包内键名重复')
      else{
        // A storage access error is global, not evidence of an empty local store.
        const before=exporting?null:bookStore.getItem(key)
        const start=line.added
        try{
          let next
          if(key==='finance-ledger-v2'||key==='folio-devices-v1')next=mergeRows(key,raw,before,mark)
          else if(key==='finance-quotes-v1'||key.startsWith('waiver:'))next=mergeDates(key,raw,before,mark)
          else{
            const value=decode(key,raw)
            if(before===null){mark('added');next=raw}
            else mark(identical(value,decode(key,before))?'repeat':'conflict')
          }
          if(line.added>start&&!exporting)plan.push({key,before,next})
        }catch{mark('skipped','格式不兼容或本机记录无法核验')}
      }
      // A review file contains only recognised finance keys. Preserve whole
      // raw strings, not a lossy reconstruction of a partly valid group.
      if(issues>previous)review.push({key,raw})
    })
    return {plan,totals,added,issues,examples,review}
  }
  function apply(result,acknowledged){
    const {plan,issues}=result
    if(issues&&!acknowledged)throw Error('请先确认仅补入可用项。')
    // Only a progress marker is persisted. Reopening the original file is
    // idempotent because the merge never rewrites existing items.
    const writes=[]
    try{
      if(plan.length>1)bookStore.setItem(interrupted,'1')
      for(const item of plan){
        const {key,before,next}=item
        if(bookStore.getItem(key)!==before)throw Error('changed')
        bookStore.setItem(key,next)
        writes.push(item)
      }
      clearMarker()
    }catch(err){
      let partial=false
      for(const {key,before,next} of writes.reverse()){
        try{
          if(bookStore.getItem(key)!==next){partial=true;continue}
          if(before===null)window.localStorage.removeItem(prefix+key)
          else bookStore.setItem(key,before)
        }catch{partial=true}
      }
      if(!partial)try{clearMarker()}catch{partial=true}
      if(partial)throw Error('部分更改未能撤回，请保留原文件，刷新并重新预览。')
      throw Error(err.message==='changed'?'预览后本机记录已更新，请重新选择迁移包。':'写入失败，已撤回本次更改。请检查浏览器存储权限和可用空间。')
    }
  }
  function open(){
    const d=document.createElement('dialog')
    d.className='portal-transfer'
    d.setAttribute('aria-labelledby','ptx-title')
    d.innerHTML='<div class="ptx-head"><h2 id="ptx-title">浏览器备份与迁移</h2><button type="button" data-exit aria-label="关闭">×</button></div>'+
      '<p>在原浏览器导出迁移包，换浏览器后选择文件预览。仅补入缺少的记录，已有内容保持不变。</p>'+
      '<div class="ptx-actions"><button type="button" data-backup>导出迁移包</button>'+
        '<button type="button" data-choose>选择迁移包</button><input type="file" accept=".json,application/json" hidden></div>'+
      '<section hidden><h3></h3><table><thead><tr><th>财务内容</th><th data-count>补入</th><th>重复</th><th>冲突</th><th>跳过</th></tr></thead><tbody></tbody></table>'+
        '<details hidden><summary></summary><ul></ul></details>'+
        '<p data-guide></p><button type="button" data-before hidden>下载导入前的本机副本</button><button data-rescue type="button" hidden>另存待复核原文</button>'+
        '<label hidden><input type="checkbox">已保留原文件，仅补入可用项</label>'+
        '<button type="button" data-apply>确认补入并刷新</button></section>'+
      '<p class="ptx-status" role="status"></p>'+
      '<small>仅包含当前浏览器的财务修改与偏好，不含健康档案、邮箱或原始账本。文件含私人信息，请妥善保管。</small>'
    document.body.append(d)
    const find=sel=>d.querySelector(sel)
    const file=find('[type=file]'),section=find('section'),status=find('[role=status]'),confirm=find('[data-apply]')
    const agree=find('[type=checkbox]'),rescue=find('[data-rescue]')
    let request=0
    d.onclose=()=>{request++;d.remove()}
    find('[data-exit]').onclick=()=>d.close()
    find(location.protocol==='file:'?'[data-backup]':'[data-choose]').className='ptx-main'
    function message(value,error=false){
      status.classList.toggle('ptx-error',error)
      status.textContent=value
    }
    function reset(){
      request++
      section.hidden=true
      agree.checked=false
      confirm.onclick=agree.onchange=rescue.onclick=null
      message('')
    }
    function download(source,suffix){
      const blob=new Blob([JSON.stringify(source)],{type:'application/json'})
      if(blob.size>maxBytes)return message('文件超过 16 MB，请按模块分开备份。',true)
      const a=document.createElement('a')
      a.href=URL.createObjectURL(blob)
      a.download='folio-'+(config.demo?'demo-':'')+'browser-'+suffix+today()+'.json'
      d.append(a)
      a.click()
      a.remove()
      setTimeout(()=>URL.revokeObjectURL(a.href),10000)
      message('已请求下载。请在下载目录确认文件。')
    }
    function show(packet,exporting){
      const result=preview(packet,exporting)
      const {plan,totals,added,issues,examples,review}=result
      find('h3').textContent=(exporting?'导出预览':'导入预览')+' · '+new Date(packet.created).toLocaleString('zh-CN',{dateStyle:'medium',timeStyle:'short'})
      find('[data-count]').textContent=exporting?'可用':'补入'
      const body=find('tbody')
      body.replaceChildren()
      for(const [label,line] of totals){
        const row=body.insertRow()
        for(const text of [label,line.added,line.repeat,line.conflict,line.skipped])row.insertCell().textContent=text
      }
      const details=find('details')
      details.hidden=!issues
      details.open=false
      find('summary').textContent=issues+' 项需要复核'+(issues>examples.length?' · 显示前 '+examples.length+' 条提示':'')
      find('ul').replaceChildren(...examples.map(example=>{
        const li=document.createElement('li')
        li.textContent=example
        return li
      }))
      const needsConsent=!!issues&&!!plan.length
      section.hidden=false
      find('label').hidden=!needsConsent
      rescue.hidden=exporting||!review.length
      rescue.onclick=()=>download(backup(review),'review-')
      confirm.hidden=!exporting&&!plan.length
      confirm.disabled=needsConsent
      agree.onchange=()=>{confirm.disabled=!agree.checked}
      const before=find('[data-before]')
      before.hidden=exporting||!plan.length||!snapshot().entries.length
      before.onclick=()=>{
        try{download(snapshot(),'before-')}
        catch{message('暂时无法创建副本，请重试。',true)}
      }
      const guide=find('[data-guide]')
      if(exporting){
        guide.textContent=issues?'整包保留旧账户和异常记录原文。当前无法核对的部分在导入时另列，不自动写入。':'整包保留本机财务修改、勾选和偏好。'
        confirm.textContent='下载完整迁移包'
        confirm.onclick=()=>download(packet,'')
      }else{
        guide.textContent='重复项内容相同。冲突项保留本机版本。'+(issues?'跳过项不写入。待复核原文只包含已识别的财务项目，按原数据组另存。请保留原文件。':'')
        confirm.textContent='确认补入 '+added+' 项并刷新'
        if(!plan.length)message('没有可补入的项目。本机记录保持不变。')
        confirm.onclick=()=>bookStore.change(()=>{
          try{apply(result,agree.checked);d.close();location.reload()}
          catch(e){reset();message(e.message,true)}
        },confirm,text=>message(text,true))
      }
    }
    find('[data-backup]').onclick=()=>{
      reset()
      try{
        const source=snapshot()
        if(!source.entries.length)return message('当前浏览器没有保存过财务修改或偏好。')
        show(source,true)
      }catch{message('无法导出，请核对本机记录和浏览器存储权限。',true)}
    }
    find('[data-choose]').onclick=()=>{reset();file.click()}
    file.onchange=async()=>{
      const chosen=file.files[0],id=++request
      file.value=''
      if(!chosen)return
      try{
        if(chosen.size>maxBytes)throw Error('文件过大，请选择 16 MB 以内的迁移包。')
        const raw=await chosen.text()
        if(id===request&&d.open)show(parse(raw),false)
      }catch(e){
        if(id===request&&d.open)message(e instanceof SyntaxError?'无法读取 JSON 文件，请检查迁移包。':e.message,true)
      }
    }
    d.showModal()
  }
  function checkInterrupted(){
    if(bookStore.getItem(interrupted)!=='1')return
    const note=document.createElement('aside')
    note.setAttribute('role','alert')
    note.className='fl-panel ob-note'
    note.textContent='上次迁移可能中断。重新选择同一文件即可核对和补入缺项。'
    const resume=document.createElement('button'),dismiss=document.createElement('button')
    resume.className=dismiss.className='ob-link'
    resume.textContent='重新预览'
    resume.onclick=open
    dismiss.textContent='已核对'
    dismiss.onclick=()=>bookStore.change(()=>{clearMarker();note.remove()},dismiss)
    note.append(resume,dismiss)
    document.getElementById('appnav').after(note)
  }
  if(typeof document!=='undefined')bookStore.change(checkInterrupted,null,()=>{})
  function shared(key){
    return Boolean(group(key))&&(['finance-ledger-v2','finance-us-plan-v1','finance-quotes-v1','folio-devices-v1'].includes(key)||
      /^(finance-v1:|waiver:|finance-points-v1:)/.test(key))
  }
  function capture(){
    if(bookStore.getItem(interrupted)==='1')throw Error('Unfinished import')
    const entries=snapshot().entries.filter(e=>shared(e.key))
    if(preview(backup(entries),true).issues)throw Error('Invalid local snapshot')
    return Object.fromEntries(entries.map(e=>[e.key,e.raw]))
  }
  function validateCopy(values){
    const entries=Object.entries(values).map(([key,raw])=>({key,raw}))
    if(entries.some(e=>!shared(e.key))||preview(backup(entries),true).issues)throw Error('Invalid update')
    return entries
  }
  function receive(values){
    const entries=validateCopy(values)
    const plan=entries.map(({key,raw})=>({key,before:bookStore.getItem(key),next:raw}))
    if(!plan.length)return
    apply({plan,issues:0})
    ensure(plan.every(item=>bookStore.getItem(item.key)===item.next))
    window.dispatchEvent(new StorageEvent('storage',{key:null}))
  }
  function label(key){
    if(key.startsWith('finance-v1:'))return key.split(':').slice(1).join(' · ')
    return group(key)
  }
  return {open,shared,capture,receive,validateCopy,label}
})()
