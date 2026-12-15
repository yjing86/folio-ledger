  // Read-only local history. No request text, health values or account names.
  if(local&&!config.demo){
    const areas={drive:'手机同步',requests:'手机交办',ledger:'账本',devices:'设备',wallet:'卡与积分',
      browser:'浏览器',health:'健康',reminders:'苹果提醒',mail:'邮件',career:'求职',today:'今日'}
    const labels={publish:'发布',receive:'接收',verify:'回读核对',audit:'校验',review:'核对',recover:'续传',apply:'执行',
      resolve:'处理',add:'新增',edit:'编辑',adjust:'更正',save:'保存',import:'导入',restore:'接收本机变更',
      remove:'移除',calendar:'打开日历',export:'导出日历文件',archive:'归档',upload:'回写',plan:'开卡计划',
      points:'积分余额',checks:'账户核对',waiver:'费用设置',exchange:'核对副本',complete:'勾选完成',refresh:'刷新',
      check:'本地勾选',preferences:'关注事项',meals:'餐食同步',attach:'关联照片',queue:'更新写入队列',accept:'接收'}
    const sourcesById={web:'网页',mac:'电脑',drive:'云端',apple:'Apple',phone:'手机'}
    const levels={start:'info',ok:'ok',review:'wait',skipped:'info',blocked:'attention',conflict:'attention',error:'attention'}
    const results={start:'开始',ok:'成功',review:'待核对',skipped:'已跳过',blocked:'已拦截',conflict:'有冲突',error:'失败'}
    const area=find('log-area'),issues=find('log-issues'),query=find('log-key'),earlier=find('earlier')
    const events=find('events'),notice=find('log-status')
    let serial=0,last=0,debounce
    for(const [key,label] of Object.entries(areas))area.add(new Option(label,key))
    viewPrefs.restore('activity.module',area)
    issues.checked=viewPrefs.flag('activity.issues')
    function byId(key){
      return '<button type="button" data-log-key="'+esc(key)+'" title="只看这组操作">'+esc(key.startsWith('ORB-')?key:key.slice(0,12))+'</button>'
    }
    function item(x){
      const when=new Intl.DateTimeFormat('zh-CN',{timeZone:displayZone,year:'numeric',month:'2-digit',day:'2-digit',
        hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(x.time))
      const name=(areas[x.area]||'本机')+' · '+(labels[x.action]||'变更')
      return '<li data-level="'+(levels[x.state]||'info')+'"><div><b>'+name+'</b><small>'+esc(when)+' · '+sourcesById[x.source]+(x.count>1?' · '+x.count+' 项':'')+'</small>'+
        '<div class="fl-log-refs">'+byId(x.trace)+(x.ref&&x.ref!==x.trace?byId(x.ref):'')+'</div></div>'+
        '<strong>'+results[x.state]+'</strong></li>'
    }
    async function logs(more=false){
      const id=++serial
      earlier.disabled=true
      if(!more){last=0;events.replaceChildren();earlier.hidden=true}
      const key=query.value.trim().replace(/^orb-/i,'ORB-')
      if(!/^(?:ORB-)?[a-f0-9]{0,64}$/.test(key)){notice.textContent='请输入请求编号或批次。';return}
      const params=new URLSearchParams({area:area.value,issues:issues.checked?'1':'0',trace:key,before:String(last)})
      notice.textContent='正在读取本机日志…'
      const data=await load('activity?'+params,AbortSignal.timeout(12000))
      if(serial!==id||!inspect.open)return
      earlier.disabled=false
      if(!data?.ok||!Array.isArray(data.items)){
        notice.textContent='未能核实日志完整性。请先查看原记录，避免重复操作。'
        return
      }
      if(data.items.length){
        events.insertAdjacentHTML('beforeend',data.items.map(item).join(''))
        last=data.items.at(-1).seq
      }
      earlier.hidden=!data.more
      notice.textContent=data.warning?'部分操作日志未保存，请核对原记录。':
        !events.children.length?(data.total?'没有符合条件的操作。':'还没有记录。'):
        zoneName(displayZone)+'时间 · 点击编号查看关联操作'
    }
    function switchPanel(on){
      find('log-pane').hidden=!on
      find('data-pane').hidden=on
      find('log').setAttribute('aria-pressed',String(on))
      find('state').setAttribute('aria-pressed',String(!on))
      inspect.scrollTop=0
      if(on)logs()
    }
    find('inspect-tabs').hidden=false
    find('log').onclick=()=>switchPanel(true)
    find('state').onclick=()=>switchPanel(false)
    earlier.onclick=()=>logs(true)
    find('log-refresh').onclick=()=>logs()
    area.onchange=()=>{viewPrefs.save('activity.module',area.value);logs()}
    issues.onchange=()=>{viewPrefs.save('activity.issues',issues.checked);logs()}
    query.oninput=()=>{clearTimeout(debounce);debounce=setTimeout(()=>logs(),220)}
    events.onclick=e=>{
      const id=e.target.closest('button')?.dataset.logKey
      if(!id)return
      query.value=query.value===id?'':id
      if(query.value){area.value='';issues.checked=false}
      inspect.scrollTop=0
      logs()
    }
    inspect.addEventListener('close',()=>{++serial;clearTimeout(debounce);query.value='';switchPanel(false)})
  }
