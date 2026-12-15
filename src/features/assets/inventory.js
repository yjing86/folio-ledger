function createInventory({rows,categoryGroup,fmt,cents,fx,today,iso,esc,view,rateBar,paintRate,codes}){
  /* @include features/assets/model.js */
  /* @include features/assets/store.js */
  /* @include features/assets/editor.js */
  const {items,images}=/*asset-data*/null
  const store=createAssetStore(items,iso,bookStore)
  const root=document.getElementById('assets')
  const dialog=document.getElementById('as-dialog')
  const $=id=>document.getElementById('as-'+id)
  const icons={
    star:'M12 3l2.9 5.7 6.3 1-4.6 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3L2.8 9.7l6.3-1Z',
    grid:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    list:'M3 5h.8M8 5h13M3 12h.8M8 12h13M3 19h.8M8 19h13',
    plus:'M12 4v16M4 12h16',search:'M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0',
    close:'M6 6l12 12M6 18 18 6',link:'M9 15l6-6M8 10l-3 3a4.25 4.25 0 1 0 6 6l3-3M16 14l3-3a4.25 4.25 0 1 0-6-6l-3 3',
    box:'M3 7l9-5 9 5v10l-9 5-9-5Zm0 0 9 5 9-5m-9 5v10M7.5 4.5l9 5',
    edit:'M4 20l4-1L21 6l-3-3L5 16Zm11-14 3 3',
    save:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
    check:'M4 12l5 5L20 6',arrow:'M4 12h16m-6-6 6 6-6 6'
  }
  const icon=k=>`<svg class="as-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[k]}"/></svg>`
  const pill=(act,label,glyph,extra='')=>`<button type="button" class="as-btn" data-as="${act}" ${extra}>${glyph?icon(glyph):''}${label}</button>`
  const opt=(v,label,selected)=>`<option value="${esc(v)}"${v===selected?' selected':''}>${esc(label)}</option>`
  const num=n=>n.toLocaleString('zh-CN')
  const money=(v,c=base)=>v==null?'—':fmt(Math.round(v),c).replace(/\.00$/,'')
  const dayCost=v=>v==null?'—':fmt(Math.round(v),base)
  const categories=()=>[...new Set([...assetCategories,...store.all().map(a=>a.category)])]
  const currencies=()=>[...new Set(['CNY','USD','HKD','EUR','GBP','JPY','CAD','AUD','SGD',...codes(),...store.all().flatMap(assetCurrencies)])]
  let expanded=false
  let base='CNY',mode='grid',scope='all',category='',sort='daily',term='',native='',selected='',seenList=[],cache=[],model
  const scopes={all:'全部',active:'在用',idle:'闲置',retired:'已退役',favorite:'收藏',review:'待核对'}
  const sorts={daily:'日均从高到低',recent:'最近购入',expensive:'成本从高到低',days:'使用最久',warranty:'保修到期顺序',name:'按名称'}
  const prefKey='folio-device-view'
  scope=viewPrefs.pick('assets.scope',Object.keys(scopes),scope)
  category=viewPrefs.pick('assets.category',categories(),category)
  native=viewPrefs.pick('assets.currency',store.all().map(a=>a.currency),native)
  try{
    const pref=JSON.parse(bookStore.getItem(prefKey))
    if(pref?.mode==='list')mode='list'
    if(currencies().includes(pref?.base))base=pref.base
    if(Object.hasOwn(sorts,pref?.sort))sort=pref.sort
  }catch{}
  function remember(){
    try{bookStore.setItem(prefKey,JSON.stringify({base,mode,sort}))}catch{}
  }
  const fallback=()=>`<span class="as-placeholder">${icon('box')}</span>`
  function art(a){
    const file=images[a.id]
    const src=a.photo||file?.src
    if(!src)return fallback()
    const {scale=1,x=0,y=0}=a.photo?{}:file.frame||{}
    return `<span class="as-photo" style="--size:${Number(scale)};--ax:${Number(x)}%;--ay:${Number(y)}%"><img src="${esc(src)}" alt="" decoding="async"></span>`
  }
  document.addEventListener('error',e=>{
    const frame=e.target.closest?.('.as-photo')
    if(frame)frame.outerHTML=fallback()
  },true)
  const editor=createAssetEditor({rows,all:store.all,fmt,fx,cents,esc,today,iso,art,currencies,categories:assetCategories,
    evidence:(...args)=>model.evidence(...args),
    version:store.version,
    save(a,version){
      const id=store.write(a,undefined,version)
      if(!a.id)reset()
      show()
      detail(id)
      return true
    },
    remove(id,version){
      try{store.write(null,id,version);close();show();return true}
      catch(e){alert(e.message);return false}
    }
  })
  function read(){
    model=assetModel({today,fx,rows:rows(),base})
    cache=store.all().map(model.evaluate)
  }
  const matches=(i,s)=>s==='all'||(s==='favorite'?i.a.favorite:s==='review'?i.review:i.status===s)
  function rememberScope(){
    viewPrefs.save('assets.scope',scope)
    viewPrefs.save('assets.category',category)
    viewPrefs.save('assets.currency',native)
  }
  function reset(){scope='all';category=term=native='';rememberScope()}
  function list(){
    const fold=value=>value.normalize('NFKC').toLowerCase().replace(/[\s·()，,\-]/g,'')
    const terms=term.trim().split(/\s+/).map(fold).filter(Boolean)
    const result=cache.filter(i=>{
      const a=i.a
      if(!matches(i,scope)||category&&a.category!==category||native&&native!==a.currency)return false
      const hay=[a.name,...(a.aliases||[]),a.category,a.finish,a.note,a.date,a.currency,...(a.tags||[]),...a.extras.map(e=>e.name)].map(v=>fold(v||'')).join(' ')
      return terms.every(t=>hay.includes(t))
    })
    const key=i=>({daily:-(i.daily??-Infinity),expensive:-(i.cost??-Infinity),days:-i.days,
      warranty:i.warranty===null?Infinity:i.warranty>=0?i.warranty:100000-i.warranty})[sort]
    return result.sort((a,b)=>sort==='name'?a.a.name.localeCompare(b.a.name,'zh-CN'):
      sort==='recent'?b.a.date.localeCompare(a.a.date):key(a)-key(b)||b.a.date.localeCompare(a.a.date))
  }
  function status(i){
    return i.ended?(i.a.sale?'已售出':'已退役'):scopes[i.status]||'待启用'
  }
  function badge(i){
    return `<span class="as-status ${i.status}">${status(i)}</span>`
  }
  function star(a){
    return `<button type="button" class="as-star" data-as="favorite" aria-label="收藏 ${esc(a.name)}" aria-pressed="${!!a.favorite}">${icon('star')}</button>`
  }
  function productName(name){
    const variant=/^(.+?)（([^（）]+)）$/.exec(name)
    return variant?[variant[1],variant[2].replace(/，/g,' · ')]:[name]
  }
  function card(i){
    const a=i.a
    const [title,subtitle=a.category]=productName(a.name)
    const flag=i.missing?'缺汇率':i.parts.some(p=>p.refundIssue)?'退款待核':i.parts.some(p=>p.invalid)?'关联已变更':!i.buy.ids.length&&!i.buy.standalone?'待关联':
      i.warranty!==null&&i.warranty>=0&&i.warranty<=30?'保修将到期':scope==='review'?
        (i.buy.review?'购入价差':i.sale?.review?'回款待核':'附加费待核'):''
    return `<div class="as-item" data-device="${a.id}">
      <button class="as-open" data-as="detail" aria-haspopup="dialog">
        <span class="as-stage">${art(a)}</span>
        <span class="as-label"><strong>${esc(title)}</strong>
          <span class="as-meta">${esc(subtitle)}${a.finish?`<i></i>${esc(a.finish)}`:''}<i></i>${num(i.days)} 天${a.extras.length?`<i></i>${a.extras.length} 笔附加`:''}</span></span>
        <span class="as-sums"><span>${money(i.cost)}</span><span>${dayCost(i.daily)}<small> / 天</small></span></span>
        <span class="as-flags">${badge(i)}${flag?`<small>${flag}</small>`:''}</span>
      </button>${star(a)}
    </div>`
  }
  /* @include features/assets/charts.js */
  function render(animate=false){
    const shown=list()
    seenList=shown
    for(const b of $('scopes').children){
      const s=b.dataset.scope
      b.setAttribute('aria-pressed',scope===s)
      b.querySelector('small').textContent=cache.filter(i=>matches(i,s)).length
    }
    for(const b of $('layout').children)b.setAttribute('aria-pressed',mode===b.dataset.layout)
    $('summary').innerHTML=summary(shown)
    bindChart($('summary'))
    $('reset').hidden=!(term||native||category||scope!=='all')
    $('count').textContent=shown.length+' 件'
    $('items').className='as-'+mode
    $('items').innerHTML=shown.length?shown.map(card).join(''):
      `<div class="as-empty">${store.all().length?'没有符合条件的设备。':'还没有设备。'} ${store.all().length?pill('reset','清空筛选'):pill('new','添加设备','plus')}</div>`
    if(animate)reveal($('items').querySelectorAll('.as-item'),24,7)
  }
  function overviewStatus(){
    const day=today()
    const owned=store.all().filter(a=>a.date<=day&&(!a.end||a.end>day))
    const active=owned.filter(a=>!a.idle).length
    const expiring=owned.filter(a=>a.warranty>=day&&assetSpan(day,a.warranty)<=30)
      .sort((a,b)=>a.warranty.localeCompare(b.warranty))
    return {active,expiring,unlinked:store.all().filter(a=>!a.links.length&&!a.standalone).length}
  }
  function notice(){
    const box=document.getElementById('equipmentChecks')
    const {expiring}=overviewStatus()
    const changed=box.dataset.count!==String(expiring.length)
    box.hidden=!expiring.length
    box.dataset.count=expiring.length
    box.innerHTML=expiring.length?'<strong>未来 30 天保修到期</strong>'+expiring.map(a=>{
      const days=assetSpan(today(),a.warranty)
      return `<button data-warranty="${a.id}"><span>${esc(a.name)}<small>${a.warranty}</small></span><b>${days?'剩 '+days+' 天':'今天到期'} ›</b></button>`
    }).join(''):''
    box.onclick=e=>{
      const id=e.target.closest('button')?.dataset.warranty
      if(id)go({id})
    }
    if(changed)updateProgress()
  }
  let pending
  function go(request){
    pending=request
    location.hash='assets'
  }
  function action(r){
    const owned=store.all().find(a=>assetLinks(a).includes(r.id))
    if(owned)return {label:'查看设备 · '+owned.name,open:()=>go({id:owned.id})}
    if(r.状态!=='已入账'||!['支出','收入'].includes(r.类型)||r.日期>today()||
      ['历史补充','年度结算'].includes(r.来源)||r.奖励说明)return null
    const sale=r.类型==='收入'
    if(sale&&!eligible(r).length)return null
    return {label:sale?'关联设备转卖':'登记设备或追加费用',open:()=>go({row:r})}
  }
  function eligible(r){
    return store.all().filter(a=>a.date<=r.日期&&(r.类型==='收入'?
      !a.end&&a.extras.every(e=>!e.date||e.date<=r.日期):!a.end||a.end>=r.日期))
  }
  function attach(r){
    const sale=r.类型==='收入'
    const name=(r.备注||r.商户||'').slice(0,80)
    const charge={amount:Number(r.金额),date:r.日期,currency:r.币种,rate:r.汇率||'',sync:true,links:[r.id]}
    const choices=eligible(r)
    popup(sale?'关联转卖回款':'关联设备',`<p>${esc(r.日期)} · ${money(cents(r),r.币种)} · ${esc(name||r.分类)}</p>
      <small>在设备编辑页保存后生效。金额跟随这笔明细，不会重复记账。</small>
      ${!sale?pill('from-bill','登记为新设备','plus'):''}
      ${choices.length?`<div class="as-attach"><select aria-label="选择已有设备"><option value="">选择已有设备</option>${choices.map(a=>opt(a.id,a.name+' · '+a.date,'')).join('')}</select>
      ${pill('attach',sale?'确认并退役':'追加费用','link','disabled')}</div>`:''}`,'manage')
    const add=dialog.querySelector('[data-as=from-bill]')
    if(add)add.onclick=()=>{
      close()
      const {amount,...source}=charge
      editor.open({...source,name,category:'',price:amount,extras:[],saleLinks:[]})
    }
    const pick=dialog.querySelector('select')
    if(!pick)return
    const attach=dialog.querySelector('[data-as=attach]')
    pick.onchange=()=>{attach.disabled=!pick.value}
    attach.onclick=()=>{
      const draft=structuredClone(store.get(pick.value))
      if(sale)Object.assign(draft,{end:charge.date,sale:charge.amount,saleRate:charge.rate,saleCurrency:charge.currency,saleLinks:charge.links,saleSync:true})
      else draft.extras.push({...charge,name:name||'附加费用',included:false})
      close()
      editor.open(draft)
      if(!sale){
        const section=document.querySelector('#ae-additions')
        section.open=true
        section.querySelector('.ae-extra:last-child [data-label]')?.focus()
      }
    }
  }
  function show(){
    notice()
    read()
    root.innerHTML=`<div class="as-top">
      <h1>设备资产</h1>
      <div class="as-controls">
        <select id="as-unit" aria-label="设备汇总币种">${currencies().map(c=>opt(c,'折合 '+c,base)).join('')}</select>
        ${pill('manage','导出与备份','save')}${pill('new','添加设备','plus')}
      </div></div>
      ${store.error()?`<p class="loss">${esc(store.error())}</p>`:''}
      <div id="as-summary"></div>
      <div class="as-filters">
        <div id="as-scopes" role="group" aria-label="设备范围">${Object.entries(scopes).map(([k,label])=>`<button data-scope="${k}">${label} <small></small></button>`).join('')}</div>
        <label class="as-search">${icon('search')}<input id="as-query" type="search" placeholder="搜索设备、标签或配件" aria-label="搜索设备、标签或配件" value="${esc(term)}"></label>
      </div>
      <div class="as-refine">
        <select id="as-category" aria-label="设备分类">${opt('','全部分类',category)+categories().map(c=>opt(c,c,category)).join('')}</select>
        <select id="as-native" aria-label="购入原币">${opt('','全部原币',native)+[...new Set(cache.map(i=>i.a.currency))].map(c=>opt(c,c,native)).join('')}</select>
        <button id="as-reset" data-as="reset">重置</button><span id="as-count" role="status"></span>
        <select id="as-sort" aria-label="设备排序">${Object.entries(sorts).map(([k,l])=>opt(k,l,sort)).join('')}</select>
        <div id="as-layout">${['grid','list'].map((k,n)=>`<button data-layout="${k}" aria-label="${n?'列表':'画廊'}">${icon(k)}</button>`).join('')}</div>
      </div>
      <div id="as-items"></div>
      <div class="as-end">${rateBar()}<small>净投入按购入价加价外费用、减转卖回款计算。日均按自然日分摊，退役后冻结。设备不重复记账，配图仅作型号参考。</small></div>`
    $('query').oninput=e=>{term=e.target.value;render()}
    $('category').onchange=e=>{category=e.target.value;rememberScope();render(true)}
    $('native').onchange=e=>{native=e.target.value;rememberScope();render(true)}
    $('sort').onchange=e=>{sort=e.target.value;remember();render(true)}
    $('unit').onchange=e=>{base=e.target.value;remember();read();render()}
    render(true)
    paintRate()
    if(pending){
      const {id,row}=pending
      pending=null
      if(id)detail(id)
      else if(row)attach(row)
    }
  }
  function popup(title,html,kind='detail'){
    dialog.dataset.kind=kind
    const [name,variant]=productName(title)
    dialog.innerHTML=`<div class="as-modal-head"><h2 id="as-title">${esc(name)}${variant?`<small>${esc(variant)}</small>`:''}</h2><button data-as="close" aria-label="关闭">${icon('close')}</button></div>${html}`
    if(!dialog.open)dialog.showModal()
    dialog.scrollTop=0
    bindChart(dialog)
  }
  function close(){selected='';if(dialog.open)dialog.close();editor.close()}
  /* @include features/assets/detail.js */
  function clicked(e){
    const b=e.target.closest('button')
    if(!b)return
    const id=b.closest('[data-device]')?.dataset.device||selected
    if(b.dataset.scope){scope=b.dataset.scope;rememberScope();render(true);return}
    if(b.dataset.layout){mode=b.dataset.layout;remember();render(true);return}
    if(b.hasAttribute('data-segment')){
      category=category===b.dataset.segment?'':b.dataset.segment
      $('category').value=category
      rememberScope()
      render(true)
      return
    }
    if(b.dataset.trace){
      const ids=b.dataset.trace.split('|')
      close()
      view({ids:new Set(ids),comparison:'设备 · '+store.get(id).name,base})
      return
    }
    switch(b.dataset.as){
      case 'breakdown':expanded=!expanded;render();break
      case 'new':editor.open({name:'',currency:native||'CNY',date:today(),category,links:[],extras:[],saleLinks:[]});break
      case 'detail':detail(id);break
      case 'edit':editor.open(store.get(id));break
      case 'extra':editor.open(store.get(id));document.querySelector('#ae-additions [data-add]')?.click();break
      case 'favorite':{
        const a=store.get(id)
        const version=store.version(id)
        bookStore.change(()=>{
          store.write({...a,favorite:!a.favorite},id,version)
          read();render()
          if(dialog.open)detail(id)
        },b)
        break
      }
      case 'close':close();break
      case 'reset':reset();show();break
      case 'manage':manage();break
    }
  }
  root.addEventListener('click',clicked)
  dialog.addEventListener('click',clicked)
  dialog.oncancel=()=>{selected=''}
  function refresh(){
    notice()
    read()
    if(!root.hidden&&$('items'))render()
    if(dialog.open&&selected)detail(selected)
  }
  bookStore.watch(e=>{
    if(!e.key||e.key===store.key){store.read();refresh()}
  })
  function peek(){
    const current=store.all().filter(a=>!a.idle&&!a.end&&a.date<=today())
    current.sort((a,b)=>b.date.localeCompare(a.date))
    const photos=current.flatMap(a=>a.photo||images[a.id]?.src||[]).slice(0,3)
    return {active:current.length,retired:store.all().filter(a=>a.end&&a.end<=today()).length,photos}
  }
  return {show,close,refresh,action,notice,overviewStatus,preview:store.preview,peek}
}
