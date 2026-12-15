// All edited records go through the host's single store. The HTML contains only
// fixed labels and icons. Values from CSV, screenshots and users are text nodes.
function createLedgerUI(api) {
  const root = document.getElementById('ledger')
  const paths = {
    filter:'M3 6h18M6 12h12M10 18h4',
    search:'M20 20l-4.6-4.6M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
    sort:'M4 6h16M4 12h11M4 18h6M19 11v10m-3-3 3 3 3-3',
    up:'M6 15l6-6 6 6',
    down:'M6 9l6 6 6-6',
    add:'M12 5v14M5 12h14',
    export:'M12 3v11m-5-5 5 5 5-5M4 15v3q0 2 2 2h12q2 0 2-2v-3',
    backup:'M3 8 12 4l9 4v8l-9 4-9-4zM3 8l9 4 9-4M12 12v8M8 6l9 4',
    back:'M14.5 6l-6 6 6 6',
    next:'M9.5 6l6 6-6 6',
    x:'m6 6 12 12M6 18 18 6',
    支出:'M6 18 18 6M7 6h11v11',
    收入:'M18 6 6 18M17 18H6V7',
    收入冲减:'M5 9h10a5 5 0 0 1 0 10h-4M9 4 4 9l5 5',
    补充:'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
    退款:'M5 9h10a5 5 0 0 1 0 10h-4M9 4 4 9l5 5'
  }
  const icon = name => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+(paths[name]||'')+'"/></svg>'
  const states=['','已入账','计划','待确认','忽略']
  const scopes={year:'年份',month:'月份',currency:'币种',type:'收支',categoryGroup:'大类',source:'来源'}
  const flows={income:'普通收入',expense:'净支出',investment:'投资净收益',transfer:'资金往来'}
  const summaries=[flows.income,flows.expense,flows.investment,'结余']
  const incoming=new Set(['家庭支持','公积金提取','押金退回','报销'])
  const outgoing=new Set(['住房押金','礼品卡充值'])
  const suggested=['工资','奖金','兼职','奖学金','银行奖励','餐饮','住房','日用','交通','学费',
                   '礼物',...incoming,...outgoing]
  const labels={已入账:'已入账',计划:'计划',待确认:'待确认',忽略:'忽略'}
  root.innerHTML=`
  <div class="ld-title">
    <h1>收支明细</h1>
    <div class="ld-actions">
      <button class="ld-btn" id="ld-backup" aria-label="备份与恢复" title="备份与恢复">${icon('backup')}<span>备份与恢复</span></button>
      <button class="ld-btn" id="ld-export" aria-label="导出 CSV" title="导出 CSV">${icon('export')}<span>导出 CSV</span></button>
      <button class="ld-btn ld-primary ld-new" id="ld-new">${icon('add')}记一笔</button>
    </div>
  </div>
  ${api.rateBar()}
  <div class="ld-summary">
    <button id="ld-totals-toggle" aria-expanded="false" aria-controls="ld-summary" hidden>
      <span id="ld-totals-label"></span><b id="ld-balance"></b>${icon('down')}
    </button>
    <div id="ld-summary"></div>
  </div>
  <div class="ld-board">
    <div class="ld-toolbar">
      <div class="ld-tabs" role="group" aria-label="状态"></div>
      <div class="ld-find">
        <label class="ld-search">${icon('search')}<input type="search" id="ld-q" aria-label="搜索交易" placeholder="搜索交易" title="搜索商户、分类、金额或备注"></label>
        <button id="ld-filter" class="ld-btn" aria-expanded="false" aria-controls="ld-scopes">${icon('filter')}筛选<span id="ld-filter-count" hidden></span></button>
      </div>
    </div>
    <div class="ld-scopes" id="ld-scopes" hidden>
      ${Object.entries(scopes).map(([key,label])=>'<select id="ld-'+key+'" aria-label="筛选'+label+'"></select>').join('')}
      <button id="ld-changed" aria-pressed="false">分类调整</button><button id="ld-reset">清空筛选</button>
    </div>
    <div id="ld-applied" class="ld-applied" hidden>
      <label id="ld-detail-filter" hidden>细分类<select id="ld-category" aria-label="筛选细分类"></select></label>
      <div id="ld-chips"></div>
    </div>
    <div class="ld-results">
      <span id="ld-count" role="status"></span>
      <div class="ld-sort-bar">
        <select id="ld-sort" aria-label="快速排序">
          <option value="new">日期从近到远</option><option value="old">日期从远到近</option>
          <option value="high">金额从大到小</option><option value="low">金额从小到大</option>
          <optgroup label="常用组合">
            <option value="monthly">每月大额优先</option><option value="grouped">各类大额优先</option>
            <option value="review">待确认优先</option>
          </optgroup>
          <option value="custom" disabled hidden>自定义</option>
        </select>
        <button type="button" id="ld-sort-open" aria-haspopup="dialog" aria-controls="ld-sort-panel">
          ${icon('sort')}多维排序<span id="ld-sort-count" hidden></span>
        </button>
      </div>
    </div>
    <div id="ld-sort-sequence" role="group" aria-label="当前排序，点击条件切换方向" hidden></div>
    <div class="ld-columns ld-thead" role="group" aria-label="点击表头排序，按住 Shift 追加条件">
      ${[['date','交易日期'],['merchant','商户 / 备注'],['category','分类'],['source','来源 / 渠道'],['status','状态'],['amount','金额']].map(([key,name])=>
        '<button type="button" data-sort-key="'+key+'">'+name+'<span aria-hidden="true"></span></button>').join('')}<span></span>
    </div>
    <div id="ld-list"></div>
    <div class="ld-foot">
      <select aria-label="每页笔数" id="ld-size"><option value="15">每页 15 笔</option><option value="30">每页 30 笔</option><option value="60">每页 60 笔</option></select>
      <div id="ld-pagination"></div>
    </div>
  </div>
  <p class="ld-note">点击明细修改记录，已入账交易会更新相应年度。手动修改保存在当前浏览器，换设备前请备份。</p>
  <dialog id="ld-sort-panel" aria-labelledby="ld-sort-title" aria-describedby="ld-sort-intro">
    <div class="ld-title"><h2 id="ld-sort-title">多维排序</h2>
      <button id="ld-sort-close" aria-label="关闭排序">${icon('x')}</button></div>
    <p id="ld-sort-intro">从上到下依次排序。上一项相同时，再比较下一项。</p>
    <div id="ld-sort-rules"></div>
    <button id="ld-sort-add">${icon('add')}添加条件</button>
    <p id="ld-sort-note"></p>
    <div class="ld-actions">
      <button id="ld-sort-reset">恢复默认</button>
      <button class="ld-btn" id="ld-sort-cancel">取消</button>
      <button class="ld-btn ld-primary" id="ld-sort-apply">应用排序</button>
    </div>
  </dialog>
  <dialog id="ld-audit" aria-labelledby="ld-audit-title">
    <div class="ld-title"><h2 id="ld-audit-title">历史补充</h2><button type="button" id="ld-audit-close" aria-label="关闭">${icon('x')}</button></div>
    <strong id="ld-audit-value"></strong>
    <p id="ld-audit-detail"></p><p id="ld-audit-caution" hidden></p><p id="ld-audit-source"></p>
    <p class="ld-note">这项差额来自历史年报与导入明细的对比。它只计入全年，不分摊到月或日。原始明细修改后，年度合计会重新计算，补充项保持不变。</p>
  </dialog>
  <dialog id="ld-editor" aria-labelledby="ld-edit-title">
    <form id="ld-form">
      <div class="ld-title"><h2 id="ld-edit-title"></h2><button type="button" id="ld-close" aria-label="关闭">${icon('x')}</button></div>
      <div id="ld-shortcuts" role="group" aria-label="常用分类">
        <button type="button" data-type="收入">家庭支持</button>
        <button type="button" data-type="收入">公积金提取</button>
      </div>
      <div class="ld-fields">
        <label>交易类型<select name="类型"><option value="支出">支出</option><option value="收入">收入</option><option>退款</option></select></label>
        <label>交易状态<select name="状态"><option>已入账</option><option>待确认</option><option>忽略</option></select></label>
        <label>金额<input type="text" name="金额" inputmode="decimal" placeholder="0.00" maxlength="15"></label>
        <label>币种<input type="text" name="币种" list="ld-iso" autocapitalize="characters" maxlength="3" placeholder="CNY / USD"></label>
        <label>日期<input type="date" min="1900-01-01" max="9999-12-31" name="日期"></label>
        <label>分类<input type="text" name="分类" list="ld-cats" placeholder="选择或填写" maxlength="32"></label>
        <label class="ld-wide">交易时区（选填）<input name="时区" list="ld-zones" maxlength="65" autocomplete="off" spellcheck="false" aria-describedby="ld-zone-note"></label>
        <small class="ld-wide" id="ld-zone-note">按交易地日历日期记账，切换时区保留所填日期。</small>
        <label class="ld-wide" id="ld-rate-field" hidden><span id="ld-rate-label"></span>
          <input type="text" name="汇率" inputmode="decimal" maxlength="20" placeholder="留空自动取价，可填银行实际汇率">
          <span id="ld-rate-preview"></span>
        </label>
        <label>商户<input name="商户" placeholder="可选" maxlength="80"></label>
        <label>支付渠道<input name="渠道" placeholder="支付宝、银行卡等" maxlength="80"></label>
        <label class="ld-wide">备注<input name="备注" placeholder="可选" maxlength="80"></label>
      </div>
      <datalist id="ld-iso"></datalist><datalist id="ld-cats"></datalist><datalist id="ld-zones"></datalist>
      <button type="button" id="ld-restore"></button>
      <p id="ld-provenance"></p>
      <button type="button" class="ld-btn" id="ld-device" hidden></button>
      <p id="ld-hint"></p>
      <div class="ld-actions"><button type="button" id="ld-ignore"></button>
        <button type="button" class="ld-btn" id="ld-cancel">取消</button>
        <button class="ld-btn ld-primary" type="submit">保存</button>
      </div>
    </form>
  </dialog>`
  const get=id=>root.querySelector('#ld-'+id)
  const node=(tag,cls,text)=>{
    const el=document.createElement(tag)
    if(cls) el.className='ld-'+cls
    if(text!=null) el.textContent=text
    return el
  }
  const number=n=>n.toLocaleString('zh-CN')
  const uniq=values=>[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-CN'))
  const format=(value,code)=>code?api.fmt(value,code):'—'
  let rows=[], matched=[], filters={}, page=1, editing, initialVersion, timer
  const dialog=get('editor'), form=get('form'),audit=get('audit')
  const compact=matchMedia('(max-width:760px)')
  const totalsToggle=get('totals-toggle')
  let totalsOpen=viewPrefs.flag('ledger.totals'),canFold=false
  get('scopes').hidden=!viewPrefs.flag('ledger.panel')
  get('filter').setAttribute('aria-expanded',String(!get('scopes').hidden))
  viewPrefs.restore('ledger.size',get('size'))
  // Save deliberate view choices only. Searches, selection IDs and temporary
  // report drill-downs never become the defaults of a new visit.
  const sticky=[...Object.keys(scopes),'flow','status','category','changed']
  function remember(...keys){
    for(const key of keys)if(sticky.includes(key))
      viewPrefs.save('ledger.'+key,key==='changed'?!!filters.changed:filters[key]||'')
  }
  function restoreSelection(){
    filters={}
    rows=api.rows()
    setOptions(filters)
    for(const name of Object.keys(scopes)){
      const value=viewPrefs.restore('ledger.'+name,get(name))
      if(value)filters[name]=value
    }
    if(!filters.type)filters.flow=viewPrefs.pick('ledger.flow',Object.keys(flows),'')
    filters.status=viewPrefs.pick('ledger.status',states,'')
    filters.changed=viewPrefs.flag('ledger.changed')
    if(filters.categoryGroup)filters.category=viewPrefs.pick('ledger.category',[...(categoriesByGroup.get(filters.categoryGroup)||[])],'')
    syncCategories()
    get('type').value=filters.type||filters.flow||''
  }
  function showTotals(){
    totalsToggle.hidden=!compact.matches||!canFold
    totalsToggle.setAttribute('aria-expanded',String(totalsOpen))
    get('summary').hidden=!totalsToggle.hidden&&!totalsOpen
  }
  compact.addEventListener('change',showTotals)
  totalsToggle.onclick=()=>{totalsOpen=!totalsOpen;viewPrefs.save('ledger.totals',totalsOpen);showTotals()}
  const field=k=>form.elements.namedItem(k)
  const zones={
    'Asia/Shanghai':'中国内地','Asia/Hong_Kong':'中国香港','Asia/Tokyo':'日本','Asia/Seoul':'韩国',
    'America/Los_Angeles':'美国太平洋','America/Denver':'美国山地','America/Chicago':'美国中部',
    'America/New_York':'美国东部','Pacific/Honolulu':'夏威夷','Europe/London':'伦敦','UTC':'协调世界时'
  }
  const adjustment=r=>r.来源==='历史补充'
  const yearLabel=y=>y==='2017'?'2018 年以前':y+' 年'
  const dateOf=r=>r.日期||''
  const changed=r=>r.原分类&&r.原分类!==r.分类
  // The stored direction is unchanged. Transfers have their own labels in filters, rows and exports.
  function displayType(r){
    const flow=api.bucket(r)
    if(flow==='transfer')return r.类型==='支出'?'转出':'转入'
    return flow==='expense'&&r.类型==='收入'?'退款':r.类型
  }
  const mapped={year:r=>api.yearOf(r),month:r=>adjustment(r)?'':dateOf(r).slice(5,7),currency:r=>r.币种,type:displayType,categoryGroup:r=>api.categoryGroup(r),source:r=>r.来源}
  const categoriesByGroup=new Map()
  // Keep this select mounted while searching or updating unrelated chips.
  function syncCategories(){
    const group=filters.categoryGroup, detail=get('category')
    get('detail-filter').hidden=!group
    if(!group){
      detail.value=''
      detail.classList.remove('ld-on')
      return
    }
    const items=uniq([...(categoriesByGroup.get(group)||[]),filters.category])
    detail.replaceChildren(new Option('全部细分类',''),...items.map(v=>new Option(v,v)))
    detail.value=filters.category||''
    detail.classList.toggle('ld-on',Boolean(filters.category))
  }
  function setOptions(filters) {
    categoriesByGroup.clear()
    for(const row of rows){
      const group=mapped.categoryGroup(row)
      if(!categoriesByGroup.has(group))categoriesByGroup.set(group,new Set())
      if(row.分类)categoriesByGroup.get(group).add(row.分类)
    }
    const options={
      year:uniq(rows.map(mapped.year)).reverse(),
      month:Array.from({length:12},(_,i)=>String(i+1).padStart(2,'0')),
      currency:uniq([...rows.map(mapped.currency),'CNY','USD','HKD']),
      type:uniq([...rows.map(mapped.type),'收入','支出','退款']),
      source:uniq([...rows.map(mapped.source),'手动']),
      categoryGroup:uniq([...categoriesByGroup.keys()])
    }
    for (const [k,items] of Object.entries(options)) {
      const select=get(k), value=filters[k]||''
      const title=k==='type'?'全部收支':'全部'+scopes[k]
      if(value&&!items.includes(value))items.push(value)
      select.replaceChildren(new Option(title,''),...items.map(v=>new Option(k==='month'?Number(v)+' 月':k==='year'?yearLabel(v):v,v)))
      if(k==='type'){
        const grouped=node('optgroup')
        grouped.label='报表口径'
        for(const [key,label] of Object.entries(flows))grouped.append(new Option(label,key))
        select.append(grouped)
      }
      select.value=value
    }
    get('type').value=filters.type||filters.flow||''
    syncCategories()
    const categories=rows.map(r=>r.分类).filter(v=>v!=='历史补充'&&!api.transferLabels.includes(v))
    get('cats').replaceChildren(...uniq([...suggested,...categories]).map(v=>new Option(v,v)))
    get('iso').replaceChildren(...uniq([...options.currency,'HKD','JPY','EUR','GBP','CAD','AUD','KRW','SGD']).map(v=>new Option(v,v)))
    get('zones').replaceChildren(...Object.entries(zones).map(([name,description])=>new Option(description,name)))
  }
  for (const s of states) {
    const button=node('button','tab',s||'全部')
    button.dataset.status=s
    button.append(node('span'))
    button.onclick=()=>{filters.status=s;remember('status');apply()}
    root.querySelector('.ld-tabs').append(button)
  }
  const base=()=>filters.base||'CNY'
  const sorter=createLedgerSort({quote:api.fx.quote,group:mapped.categoryGroup,kind:displayType,
    merchant:r=>adjustment(r)?'历史补充 · '+adjustmentTitle(r):r.商户||r.备注})
  const ordering=ledgerSortControls({root,get,node,icon,sorter,apply,base})
  const newTotals=()=>({values:[0,0,0,0],incoming:0,outgoing:0,count:0})
  function accumulate(t,bucket,signed){
    if(bucket==='transfer'){
      if(signed>=0)t.incoming+=signed
      else t.outgoing-=signed
      t.count++
      return
    }
    if(bucket==='income')t.values[0]+=signed
    if(bucket==='expense')t.values[1]-=signed
    if(bucket==='investment')t.values[2]+=signed
    t.values[3]+=signed
  }
  function updateTotals() {
    const totals=new Map(), wrap=get('summary')
    let bookedCount=0, pending=0, others=0, adjustments=0
    const equivalent=newTotals()
    for (const r of matched) {
      if (r.状态!=='已入账') continue
      const t=totals.get(r.币种)||newTotals()
      const signed=api.signed(r),bucket=api.bucket(r)
      accumulate(t,bucket,signed)
      totals.set(r.币种,t)
      const q=api.fx.quote(r,base())
      if(r.币种!==base())others++
      if(q)accumulate(equivalent,bucket,Math.sign(signed)*q.value)
      else pending++
      if(adjustment(r))adjustments++
      bookedCount++
    }
    const expanded=wrap.querySelector('.ld-native')?.open
    wrap.replaceChildren()
    if(!bookedCount) {
      wrap.append(node('p','explain',matched.length?'所选明细均未入账，暂不计入收支。':'当前没有符合条件的明细。'))
    }
    const summary=[...totals.entries()].sort()
    if(others&&bookedCount>pending)summary.unshift([base(),equivalent])
    // A partial FX total must never appear as the balance of the full selection.
    canFold=bookedCount>0&&!pending
    if(canFold){
      const [currency,total]=summary[0]
      const balance=total.values[3]
      const transfersOnly=total.count===bookedCount
      const value=transfersOnly?total.incoming-total.outgoing:balance
      get('totals-label').textContent=(transfersOnly?'往来净额':'结余')+' · '+(total===equivalent?'折合 ':'')+currency
      get('balance').textContent=format(value,currency)
      get('balance').classList.toggle('ld-negative',value<0)
    }
    showTotals()
    const native=totals.size>1&&others&&bookedCount>pending?node('details','native'):null
    if(native){
      native.open=!!expanded
      native.append(node('summary','native-title','查看原币小计 · '+[...totals.keys()].sort().join(' / ')))
    }
    for (const [currency,t] of summary) {
      const group=node('div','metrics')
      const projected=t===equivalent
      if(projected)group.classList.add('ld-combined')
      group.append(node('strong','code',projected?'折合 '+currency:currency))
      t.values.forEach((value,i)=>{
        const item=node('div','metric')
        item.append(node('span','caption',summaries[i]),node('b',value<0&&i!==1?'negative':i===0||i===2&&value>0?'in':'',format(value,currency)))
        group.append(item)
      })
      if(t.count){
        const note=node('p','transfers')
        const net=t.incoming-t.outgoing
        note.append(node('span','','资金往来 · '+number(t.count)+' 笔'),
          node('span','','转入 '+format(t.incoming,currency)),node('span','','转出 '+format(t.outgoing,currency)),
          node('b','','净额 '+(net>0?'+':'')+format(net,currency)),
          node('span','','不计入收支和结余'))
        group.append(note)
      }
      if(native&&!projected)native.append(group)
      else wrap.append(group)
    }
    if(native)wrap.append(native)
    if(pending)wrap.append(node('p','explain',pending+' 笔缺少汇率，暂未计入 '+base()+' 折算合计。可打开明细填写实际汇率。'))
    if(adjustments){
      const note=node('div','audit-note')
      const button=node('button','audit-link',filters.source==='历史补充'?'查看全部来源':'查看补充项')
      button.onclick=()=>{
        filters.source=filters.source==='历史补充'?'':'历史补充'
        get('source').value=filters.source
        remember('source')
        apply()
        get(get('scopes').hidden?'filter':'source').focus({preventScroll:true})
      }
      note.append(node('span','', '含 '+adjustments+' 项历史补充，仅计入年度。'),button)
      wrap.append(note)
    }
    get('count').textContent=number(matched.length)+' 笔 · '+number(bookedCount)+' 笔已入账'
    get('export').disabled=!matched.length
  }
  function showContext(){
    const box=get('chips')
    const folded=get('scopes').hidden
    box.replaceChildren()
    let count=0
    function chip(text,clear){
      count++
      const button=node('button','scope-chip',text)
      button.setAttribute('aria-label','移除筛选 · '+text)
      button.insertAdjacentHTML('beforeend',icon('x'))
      button.onclick=()=>{
        const index=Array.from(box.children).indexOf(button)
        const before={...filters}
        clear()
        remember(...sticky.filter(key=>before[key]!==filters[key]))
        setOptions(filters)
        apply()
        const target=box.children[index]||get('filter')
        target.focus({preventScroll:true})
      }
      box.append(button)
    }
    for(const key of Object.keys(scopes)){
      const value=filters[key]
      if(!value)continue
      if(!folded){count++;continue}
      const label=key==='year'?yearLabel(value):key==='month'?Number(value)+' 月':value
      chip(label,()=>{
        delete filters[key]
        if(key==='categoryGroup')delete filters.category
      })
    }
    if(filters.category&&(folded||!filters.categoryGroup))chip('细分类 · '+filters.category,()=>{delete filters.category})
    else if(filters.category)count++
    if(filters.changed){
      if(folded)chip('分类调整',()=>{delete filters.changed})
      else count++
    }
    if(filters.ids)chip((filters.comparison||(filters.evidence?'建议依据':'奖励关联'))+' · '+filters.ids.size+' 笔',()=>{delete filters.ids})
    if(filters.flow&&(folded||filters.type))chip(flows[filters.flow],()=>{delete filters.flow})
    else if(filters.flow)count++
    if(filters.mode==='priced')chip('折合 '+base(),()=>{delete filters.mode})
    if(filters.missing)chip('缺少 '+filters.missing+' 汇率',()=>{
      delete filters.missing;delete filters.from;delete filters.yearPrefix
    })
    if(folded&&count>1){
      const reset=node('button','remove-all','清空筛选')
      reset.onclick=()=>{clearSelection();get('filter').focus({preventScroll:true})}
      box.append(reset)
    }
    get('filter-count').hidden=!count
    get('filter-count').textContent=String(count)
    get('detail-filter').hidden=folded||!filters.categoryGroup
    box.hidden=!box.childElementCount
    get('applied').hidden=box.hidden&&get('detail-filter').hidden
  }
  get('filter').onclick=()=>{
    const panel=get('scopes')
    panel.hidden=!panel.hidden
    viewPrefs.save('ledger.panel',!panel.hidden)
    get('filter').setAttribute('aria-expanded',String(!panel.hidden))
    showContext()
  }
  function apply(reset=true){
    clearTimeout(timer)
    if(reset) page=1
    const terms=(filters.q||'').trim().toLowerCase().split(/\s+/).filter(Boolean)
    const active=Object.keys(scopes).filter(k=>filters[k])
    for(const k of Object.keys(scopes)) get(k).classList.toggle('ld-on',Boolean(filters[k]||k==='type'&&filters.flow))
    showContext()
    const counts=new Map()
    matched=rows.filter(r=>{
      if(filters.ids&&!filters.ids.has(r.id))return false
      if(filters.category&&r.分类!==filters.category)return false
      if(filters.changed&&!changed(r)) return false
      if(active.some(k=>mapped[k](r)!==filters[k])) return false
      if(filters.flow&&api.bucket(r)!==filters.flow)return false
      if(filters.mode==='priced'&&(base()!=='CNY'&&api.yearOf(r)<'2026'||!api.fx.quote(r,base())))return false
      if(filters.missing&&(dateOf(r)<filters.from||filters.yearPrefix&&!dateOf(r).startsWith(filters.yearPrefix)||api.fx.quote(r,filters.missing)))return false
      if(terms.length) {
        const text=[r.日期,r.商户,r.备注,mapped.categoryGroup(r),r.分类,r.原分类,r.金额,r.币种,r.渠道,displayType(r),r.来源,r.时区,r.项目,r.定位].join(' ').toLowerCase()
        if(!terms.every(t=>t==='给对象'?r.用途标记===t:text.includes(t))) return false
      }
      for(const key of ['',r.状态]) counts.set(key,(counts.get(key)||0)+1)
      return !filters.status||r.状态===filters.status
    })
    for(const b of root.querySelectorAll('.ld-tab')){
      b.lastChild.textContent=number(counts.get(b.dataset.status)||0)
      b.setAttribute('aria-pressed',String(b.dataset.status===(filters.status||'')))
    }
    get('changed').setAttribute('aria-pressed',String(Boolean(filters.changed)))
    get('reset').disabled=!filters.category&&!filters.ids&&!filters.missing&&!filters.flow&&!filters.mode&&!filters.changed&&!active.length&&!terms.length&&!filters.status
    matched=ordering.ordered(matched)
    ordering.describe()
    updateTotals()
    drawRows()
  }
  function adjustmentTitle(r){
    return ({收入年度:'收入补充',支出年度:'支出补充',投资年度:'投资收益补充'})[r.项目]||'年度补充'
  }
  function inspect(r){
    get('audit-title').textContent=yearLabel(api.yearOf(r))+' · '+adjustmentTitle(r)
    const value=api.signed(r)
    get('audit-value').textContent=(value>0?'+':'')+format(value,r.币种)
    get('audit-detail').textContent=r.备注||'该年度明细与原年报存在差异。'
    get('audit-caution').hidden=!r.提示
    get('audit-caution').textContent=r.提示||''
    get('audit-source').textContent=['历史补充 · 只读',r.定位].filter(Boolean).join(' · ')
    audit.showModal()
    audit.scrollTop=0
  }
  function drawRows(){
    const size=Number(get('size').value)
    const pages=Math.max(1,Math.ceil(matched.length/size))
    page=Math.max(1,Math.min(page,pages))
    const list=get('list')
    list.replaceChildren()
    for(const r of matched.slice((page-1)*size,page*size)) {
      const b=node('button','columns')
      b.classList.add('ld-row')
      b.dataset.status=r.状态
      b.dataset.kind=displayType(r)
      const extra=adjustment(r)
      b.classList.toggle('ld-adjustment',extra)
      b.setAttribute('aria-haspopup','dialog')
      b.onclick=()=>r.来源==='年度结算'?api.settle(api.yearOf(r)):extra?inspect(r):edit(r)
      const merchant=node('span','merchant')
      const symbol=node('span','direction')
      symbol.innerHTML=extra?icon('补充'):Object.hasOwn(paths,r.类型)?icon(r.类型):''
      const info=node('span','info')
      info.append(node('strong','cut',extra?'历史补充 · '+adjustmentTitle(r):r.商户||r.备注||r.分类||'未填写'))
      if((extra||r.商户)&&r.备注)info.append(node('small','cut',r.备注))
      merchant.append(symbol,info)
      const amount=node('span','amount')
      const price=r.金额&&r.币种 ? format(api.cents(r),r.币种):'—'
      const estimate=r.奖励说明?.includes('估算')?'估算':''
      amount.append(node('b','',price==='—'?price:(api.signed(r)<0?'−':'+')+price),node('small','', [r.币种,extra?'只读':b.dataset.kind,estimate].filter(Boolean).join(' · ')))
      if(r.币种&&r.金额&&r.币种!==base()&&r.状态==='已入账'){
        const q=api.fx.quote(r,base())
        amount.append(node('small','quote',q?'≈ '+format(q.value,base()):'待折算'))
        amount.title=q?'1 '+r.币种+' ≈ '+q.rate+' '+base()+' · '+api.fx.label(q):'暂无可用汇率'
      }
      const next=node('span','next')
      next.innerHTML=icon('next')
      const channel=node('span','channel')
      channel.append(node('span','cut',r.来源))
      if(r.定位)channel.title=r.定位
      if(r.渠道)channel.append(node('small','cut',r.渠道))
      const category=node('span','cat')
      category.append(node('span','cut',r.分类||'未分类'))
      const group=mapped.categoryGroup(r)
      if(group&&group!==r.分类)category.append(node('small','cut',group))
      if(r.用途标记)category.append(node('small','cut',r.用途标记))
      if(changed(r)) category.append(node('small','cut','原分类 · '+r.原分类))
      category.title=group===r.分类?group:[group,r.分类].filter(Boolean).join(' / ')
      const date=node('span','date',extra||r.来源==='年度结算'?yearLabel(api.yearOf(r)):r.日期||'日期待确认')
      if(r.时区&&r.时区!==api.zone())date.append(node('small','cut',zones[r.时区]||r.时区))
      b.append(date,merchant,category,channel,node('span','state',labels[r.状态]),amount,next)
      list.append(b)
    }
    if(!matched.length)list.append(node('p','empty','没有匹配的记录，调整关键词或清空筛选后重试。'))
    const pager=get('pagination')
    pager.replaceChildren()
    function jump(n,path='') {
      const b=node('button','page',String(n))
      if(path) {
        b.innerHTML=icon(path)
        b.setAttribute('aria-label',path==='back'?'上一页':'下一页')
      } else if(n===page) b.setAttribute('aria-current','page')
      b.disabled=n<1||n>pages
      b.onclick=()=>{
        page=n; drawRows()
        get('count').scrollIntoView({block:'start'})
        get('list').querySelector('button')?.focus({preventScroll:true})
      }
      pager.append(b)
    }
    jump(page-1,'back')
    for(let n=1;n<=pages;n++){
      if(n===1||n===pages||Math.abs(n-page)<=1)jump(n)
      else if(Math.abs(n-page)===2)pager.append(node('span','','…'))
    }
    jump(page+1,'next')
  }
  function exportCSV(){
    const cols=['日期','时区','状态','类型','金额','币种','大类','分类','原分类','商户','渠道','备注','来源','定位','项目','用途标记']
    const quote=v=>{
      let s=String(v??'')
      if(/^[\s\uFEFF]*[=+\-@＝＋－＠]|^[\r\t\n]/u.test(s))s="'"+s
      return '"'+s.replaceAll('"','""')+'"'
    }
    const text=[[...cols,'统计口径','折算币种','折算金额','每单位原币汇率','汇率日期','汇率来源','获取时间（UTC）'],...matched.map(r=>{
      const q=r.状态==='已入账'?api.fx.quote(r,base()):null
      const zone=adjustment(r)?'':r.时区||api.zone()
      return [...cols.map(k=>k==='时区'?zone:k==='大类'?mapped.categoryGroup(r):k==='类型'?displayType(r):r[k]),flows[api.bucket(r)],base(),q?(q.value/100).toFixed(2):'',q?.rate,q?.date,q?.source||(r.状态==='已入账'?'待折算':''),q?.time?new Date(q.time).toISOString():'']
    })].map(values=>values.map(quote).join(',')).join('\r\n')
    const url=URL.createObjectURL(new Blob(['\uFEFF',text],{type:'text/csv;charset=utf-8;'}))
    const a=node('a')
    a.href=url; a.download='收支明细-'+api.today()+'.csv'
    root.append(a); a.click(); a.remove()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
  }
  const shortcuts=get('shortcuts')
  for(const button of shortcuts.children)button.onclick=()=>{
    const restore=button.getAttribute('aria-pressed')==='true'
    field('分类').value=restore?editing.分类:button.textContent
    field('类型').value=restore?editing.类型:button.dataset.type
    field('分类').setCustomValidity('')
    hint()
    field('金额').focus()
  }
  function hint(){
    const booked=field('状态').value==='已入账'
    const date=field('日期').value
    const type=field('类型'),category=field('分类').value.trim()
    const flow=api.bucket({类型:type.value,分类:category})
    const transfer=flow==='transfer'
    type.options[0].textContent=transfer?'转出':'支出'
    type.options[1].textContent=transfer?'转入':flow==='expense'&&type.value==='收入'?'退款到账':'收入'
    for(const button of shortcuts.children)
      button.setAttribute('aria-pressed',String(category===button.textContent&&
        type.value===button.dataset.type))
    const auto=booked&&editing.到期入账==='是'&&field('类型').value==='收入'
    let localDay=api.today()
    try{localDay=api.today(field('时区').value.trim()||api.zone())}catch{}
    const code=field('币种').value.trim().toUpperCase()
    const foreign=/^[A-Z]{3}$/.test(code)&&code!=='CNY'
    get('rate-field').hidden=!foreign
    if(foreign){
      const manual=field('汇率').value.trim()
      const amount=field('金额').value.trim()
      const q=api.fx.quote({日期:date,时区:field('时区').value.trim(),币种:code,金额:amount||'1',汇率:manual})
      get('rate-label').textContent='结算汇率（可选） · 1 '+code+' 对应人民币金额'
      get('rate-preview').textContent=date>localDay?(auto?'计划保留原币，到期按交易日汇率折算。':'计划保留原币，确认交易后折算。'):
        manual&&!api.fx.validRate(manual)?'请输入大于零的汇率。':
        q?(Number(amount)>0?'折合 '+format(q.value,'CNY')+' · ':'')+'1 '+code+' ≈ ¥'+q.rate+' · '+api.fx.label(q):
        '暂缺报价，原币照常保存，待取得汇率后计入折算报表。'
    }
    get('hint').textContent= !booked?'此记录暂不计入收支，之后可重新编辑。':
      date>localDay?(auto?'此笔交易先列入计划，到期自动入账。':'未来交易先列入计划，到期转待确认，确认后计入。'):
      transfer?'这笔资金往来只记录转入或转出，不计入收支和结余。':
      flow==='expense'&&type.value!=='支出'?'退款会抵扣原币种的支出。':
      date&&date<'2026-01-01'?'修改会更新历史收支与年度合计。已有历史补充项保持不变。':
      '保留原币金额，按交易日汇率汇总。'
    for(const k of ['金额','日期','币种','分类'])field(k).required=booked
  }
  function edit(row){
    initialVersion=api.editVersion(row?.id)
    const kind=['支出','收入','退款'].includes(filters.type)?filters.type:
      filters.type==='转入'||filters.flow==='income'||incoming.has(filters.category)?'收入':'支出'
    const category=filters.category==='历史补充'?'':filters.category||''
    editing=row||{id:'',来源:'手动',定位:'',日期:api.today(),状态:'已入账',币种:filters.currency||'CNY',类型:kind,分类:category}
    field('时区').placeholder='跟随账本 · '+api.zone()
    for(const el of form.elements) if(el.name){
      el.setCustomValidity('')
      el.value=el.name==='状态'&&editing.状态==='计划'?'已入账':editing[el.name]||''
    }
    get('edit-title').textContent=row?'编辑明细':'记一笔'
    get('provenance').textContent=[editing.来源,editing.定位,editing.原金额&&'原始导出金额 '+editing.原金额,editing.奖励说明].filter(Boolean).join(' · ')
    const action=row&&api.deviceAction?.(row)
    const device=get('device')
    device.hidden=!action
    device.disabled=false
    device.textContent=action?.label||''
    device.onclick=action?()=>{close();action.open()}:null
    get('restore').hidden=!changed(editing)
    get('restore').textContent='恢复原分类「'+(editing.原分类||'')+'」'
    get('ignore').hidden=!row
    get('ignore').textContent=editing.状态==='忽略'?'恢复入账':'忽略此笔'
    hint()
    dialog.showModal()
    dialog.scrollTop=0
    if(!row)field('金额').focus()
  }
  const close=()=>{
    ordering.close()
    if(dialog.open)dialog.close()
    if(audit.open)audit.close()
  }
  function commit(record){
    const expected=initialVersion
    bookStore.change(()=>{
      if(api.save(record,expected)!==true)return
      close()
      refresh()
    },form)
  }
  get('ignore').onclick=()=>{
    if(editing.状态==='忽略'){
      field('状态').value='已入账'
      hint()
      form.requestSubmit()
    }else{
      commit({...editing,状态:'忽略'})
    }
  }
  form.oninput=e=>{
    get('device').disabled=true
    if(e.target.name)e.target.setCustomValidity('')
    if(e.target.name==='分类'){
      const label=e.target.value.trim()
      if(incoming.has(label))field('类型').value='收入'
      if(outgoing.has(label))field('类型').value='支出'
    }
    if(['币种','日期'].includes(e.target.name)){
      field('汇率').value=''
      field('汇率').setCustomValidity('')
    }
    hint()
  }
  form.onsubmit=e=>{
    e.preventDefault()
    const values={...editing}
    for(const [k,v] of new FormData(form)) values[k]=v.trim()
    values.币种=values.币种.toUpperCase()
    values.金额=values.金额.replace(/^\./,'0.')
    const fail=(k,t)=>{field(k).setCustomValidity(t);field(k).reportValidity()}
    if(values.时区){
      try{
        if(!/^[a-zA-Z][a-zA-Z0-9_+\-/]*$/.test(values.时区))throw Error()
        values.时区=new Intl.DateTimeFormat('zh-CN',{timeZone:values.时区}).resolvedOptions().timeZone
      }catch{return fail('时区','请填有效时区，例如 America/Los_Angeles，或留空跟随账本。')}
    }
    if(values.币种&&!/^[A-Z]{3}$/.test(values.币种))return fail('币种','请填写三位币种代码，例如 CNY。')
    values.汇率=values.汇率.replace(/^\./,'0.')
    if(!values.币种||values.币种==='CNY')values.汇率=''
    if(values.汇率&&!api.fx.validRate(values.汇率))return fail('汇率','请填写 0 到 1,000,000 之间的正数，最多 12 位小数。')
    if(values.金额&&(!/^\d{1,12}(\.\d{1,2})?$/.test(values.金额)||Number(values.金额)<=0))return fail('金额','请输入正数，最多保留两位小数。')
    if(values.状态==='已入账')for(const k of ['日期','金额','币种','分类'])if(!values[k])return fail(k,'请填写'+k)
    if(values.金额) values.金额=Number(values.金额).toFixed(2)
    commit(values)
  }
  function refresh() {
    rows=api.rows()
    setOptions(filters)
    apply(false)
  }
  function show(f={}) {
    if(f===null)restoreSelection()
    else filters={...f}
    get('q').value=filters.q||''
    page=1
    if(f===null)apply(false)
    else refresh()
  }
  function clearSelection(){
    show()
    remember(...sticky)
  }
  get('audit-close').onclick=close
  get('close').onclick=get('cancel').onclick=close
  get('new').onclick=()=>edit(null)
  get('backup').onclick=()=>api.openBackup()
  get('export').onclick=exportCSV
  get('reset').onclick=clearSelection
  get('changed').onclick=()=>{filters.changed=!filters.changed;remember('changed');apply()}
  get('restore').onclick=()=>{
    field('分类').value=editing.原分类
    field('分类').setCustomValidity('')
    hint()
    field('分类').focus()
  }
  get('category').onchange=e=>{
    filters.category=e.target.value
    remember('categoryGroup','category')
    e.target.classList.toggle('ld-on',Boolean(filters.category))
    apply()
  }
  for(const k of Object.keys(scopes)) get(k).onchange=e=>{
    const value=e.target.value
    if(k==='type'){
      filters.flow=Object.hasOwn(flows,value)?value:''
      filters.type=filters.flow?'':value
    }else filters[k]=value
    if(k==='categoryGroup'){
      delete filters.category
      syncCategories()
      remember('category')
    }
    if(k==='type')remember('flow')
    remember(k)
    apply()
  }
  get('q').oninput=e=>{
    filters.q=e.target.value
    clearTimeout(timer)
    timer=setTimeout(apply,110)
  }
  get('size').onchange=e=>{viewPrefs.save('ledger.size',e.target.value);page=1;drawRows()}
  window.addEventListener('hashchange',()=>{if(location.hash!=='#ledger')close()})
  function reprice(){
    refresh()
    if(dialog.open)hint()
  }
  return {show,refresh,close,reprice}
}
