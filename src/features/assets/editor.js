// The editor only changes asset records. A reference to a payment never creates a payment.
function createAssetEditor(api){
  const {esc,fmt,fx,cents,today,iso}=api
  const icon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${{
    close:'M6 6l12 12M6 18 18 6',add:'M5 12h14M12 5v14',next:'M9 5l7 7-7 7',
    star:'M12 3l2.9 5.8 6.4.9-4.6 4.6 1 6.3L12 17.7l-5.7 2.9 1-6.3-4.6-4.6 6.4-.9Z',
    link:'M9 15l6-6M8 10l-3 3a4.25 4.25 0 1 0 6 6l3-3M16 14l3-3a4.25 4.25 0 1 0-6-6l-3 3',
    photo:'M3 8h4l2-3h6l2 3h4v12H3ZM15.5 13.5a3.5 3.5 0 1 1-7 0a3.5 3.5 0 1 1 7 0',
    search:'M20 20l-5-5M17 10a7 7 0 1 1-14 0a7 7 0 0 1 14 0'
  }[name]}"/></svg>`
  const modal=(id,title)=>{
    const d=document.createElement('dialog')
    d.id=id
    d.className='ae-modal'
    d.setAttribute('aria-labelledby',title)
    document.body.append(d)
    return d
  }
  const editor=modal('asset-editor','ae-title'), picker=modal('asset-bills','ae-bill-title')
  const close=()=>{picker.close();editor.close()}
  const options=values=>[...new Set(values)].filter(Boolean).map(v=>`<option value="${esc(v)}"></option>`).join('')
  const valid=assetBillAllowed
  const links=a=>[...(a.links||[]),...(a.saleLinks||[]),...(a.extras||[]).flatMap(x=>x.links||[])]
  function owners(except){
    const used=new Map()
    for(const asset of api.all())if(asset.id!==except)for(const id of links(asset))used.set(id,asset.name)
    return used
  }
  const rowName=r=>[...new Set([r.商户,r.备注].filter(Boolean))].join(' · ')||r.分类
  const rowAmount=r=>fmt(cents(r),r.币种)
  function pickBills({ids,candidates,sale,used,amount,code,date,title,apply}){
    const selected=new Set(ids),suggested=new Set(candidates)
    const eligible=api.rows().filter(r=>valid(r,sale))
    // Candidates are suggestions only. Even exact price or date matches need confirmation.
    const order=r=>(selected.has(r.id)?16:0)+(suggested.has(r.id)?8:0)+
      (amount&&code===r.币种&&amount===cents(r)?4:0)+(date===r.日期?2:0)
    const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[\s,]/g,'')
    const searchRows=eligible.map(r=>({r,score:order(r),text:normalize([r.日期,r.分类,r.备注,r.商户,r.金额,r.币种,r.渠道].join(' '))}))
      .sort((a,b)=>b.score-a.score||b.r.日期.localeCompare(a.r.日期))
    picker.innerHTML=`
      <div class="ae-head"><button type="button" data-cancel>取消</button><h2 id="ae-bill-title">${esc(title)} · 关联流水</h2>
        <button type="button" data-confirm>完成</button></div>
      <div class="ae-filter"><label>${icon('search')}<input aria-label="搜索流水" type="search" placeholder="搜索金额、日期、商户"></label>
        <button type="button" aria-pressed="false" data-selected></button></div>
      <p>仅显示已入账的${sale?'收入':'支出和退款，可多选并抵减退款'}。关联不会新增或修改账单。</p>
      <div class="ae-results"></div>`
    const results=picker.querySelector('.ae-results'),search=picker.querySelector('input'),selectedBtn=picker.querySelector('[data-selected]')
    let onlySelected=false,limit=30
    function count(){selectedBtn.textContent='已选 '+selected.size}
    function render(more=false){
      const words=search.value.trim().split(/\s+/).map(normalize)
      const list=searchRows.filter(({r,text})=>(!onlySelected||selected.has(r.id))&&words.every(t=>text.includes(t)))
      results.innerHTML=list.slice(0,limit).map(({r})=>{
        const taken=used.get(r.id)
        const hint=taken?'已关联 '+taken:suggested.has(r.id)?'候选':''
        return `<label><input type="checkbox" value="${esc(r.id)}" ${selected.has(r.id)?'checked':taken?'disabled':''}>
          <span>${esc(rowName(r))}<small>${esc(r.日期)} · ${esc(r.类型)} · ${esc(r.分类)}${hint?' · '+esc(hint):''}</small></span>
          <b>${esc(rowAmount(r))}</b></label>`
      }).join('')||'<p>没有匹配的流水</p>'
      if(limit<list.length){
        const button=document.createElement('button')
        button.type='button'
        button.textContent='显示更多 · 还有 '+(list.length-limit)+' 笔'
        button.onclick=()=>{limit+=30;render(true)}
        results.append(button)
      }
      if(!more)results.scrollTop=0
      count()
    }
    results.onchange=e=>{
      const input=e.target
      if(input.checked)selected.add(input.value)
      else selected.delete(input.value)
      if(onlySelected)render(true)
      else count()
    }
    selectedBtn.onclick=()=>{
      onlySelected=!onlySelected
      selectedBtn.setAttribute('aria-pressed',onlySelected)
      limit=30
      render()
    }
    search.oninput=()=>{limit=30;render()}
    picker.querySelector('[data-cancel]').onclick=()=>picker.close()
    picker.querySelector('[data-confirm]').onclick=()=>{picker.close();apply([...selected])}
    render()
    picker.showModal()
  }
  function open(asset={}){
    close()
    const a=structuredClone(asset), day=today()
    const base=a.currency||'CNY'
    const existing=Boolean(a.id), expected=api.version(a.id)
    const choices=[...api.categories,...api.all().map(o=>o.category)]
    const bills=new Map(api.rows().map(r=>[r.id,r]))
    editor.innerHTML=`<form novalidate autocomplete="off">
      <div class="ae-head">
        <h2 id="ae-title">${existing?'编辑设备':'添加设备'}</h2>
        <button type="button" id="ae-favorite" aria-label="收藏设备" aria-pressed="${Boolean(a.favorite)}">${icon('star')}</button>
        <button type="button" data-close aria-label="关闭">${icon('close')}</button>
      </div>
      <div class="ae-scroll">
        <datalist id="ae-categories">${options(choices)}</datalist>
        <datalist id="ae-codes">${options([base,'CNY','USD','HKD',...api.currencies()])}</datalist>
        <div class="ae-device">
          <div class="ae-picture">
            <button type="button" data-photo aria-label="更换设备图片"><span></span><i>${icon('photo')}</i></button>
            <input type="file" hidden accept="image/jpeg,image/png,image/webp">
            <button type="button" data-clear-photo>还原图片</button>
          </div>
          <div class="ae-fields">
            <label class="ae-wide">设备名称<input name="name" value="${esc(a.name)}" maxlength="100" placeholder="名称或型号" autofocus></label>
            <label class="ae-wide">外观与配色<input name="finish" value="${esc(a.finish||'')}" maxlength="48" placeholder="颜色、表带或材质（选填）"></label>
            <label>分类<input name="category" list="ae-categories" maxlength="30" value="${esc(a.category)}" placeholder="选择或填写"></label>
            <label>使用状态<select name="status"><option value="active">在用</option><option value="idle">闲置</option><option value="retired">已退役</option></select></label>
          </div>
        </div>
        <div class="ae-block" data-purchase></div>
        <div class="ae-block" data-sale></div>
        <details class="ae-block" id="ae-additions">
          <summary>配件与二次消费 <small></small>${icon('next')}</summary>
          <div data-extras></div>
          <button type="button" data-add>${icon('add')}添加费用</button>
        </details>
        <details class="ae-block" id="ae-meta">
          <summary>保修、目标与备注 ${icon('next')}</summary>
          <div class="ae-fields">
            <label>保修到期日<input type="date" name="warranty" value="${esc(a.warranty)}"></label>
            <label><span data-target></span><input name="target" inputmode="decimal" placeholder="未设置" maxlength="14" value="${a.target?esc(a.target):''}"></label>
            <label class="ae-wide">标签<input name="tags" maxlength="200" placeholder="用逗号分隔" value="${esc((a.tags||[]).join('，'))}"></label>
            <label class="ae-wide">备注<textarea name="note" maxlength="500" rows="2" placeholder="购买渠道、配置或维护信息">${esc(a.note)}</textarea></label>
          </div>
        </details>
      </div>
      <div class="ae-actions">
        <p role="alert" hidden></p>
        ${existing?'<button type="button" data-delete>删除设备</button>':''}
        <button type="button" data-cancel>取消</button><button type="submit">保存</button>
      </div>
    </form>`
    const form=editor.querySelector('form'), $=s=>form.querySelector(s)
    const field=name=>form.elements.namedItem(name)
    const status=field('status'), favorite=$('#ae-favorite'),error=$('[role=alert]')
    const parts=new Set()
    function problem(message,el){
      error.textContent=message
      error.hidden=false
      if(el){
        for(let p=el.parentElement;p&&p!==editor;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true
        el.focus()
        el.scrollIntoView({block:'nearest'})
      }
    }
    function part(container,raw,kind){
      const sale=kind==='sale',extra=kind==='extra'
      const title=sale?'退役':extra?'费用':'购入'
      let ids=[...(raw.links||[])]
      const candidates=raw.candidates||[]
      const name=extra?'费用金额':sale?'转卖回款':'购入价格'
      container.innerHTML=`
        ${extra?`<div class="ae-extra-head"><input aria-label="费用名称" data-label maxlength="80" placeholder="费用名称，如换屏" value="${esc(raw.name)}"><button type="button" data-remove>移除</button></div>`:''}
        ${extra?`<label class="ae-kind">费用性质<select data-role>${Object.entries(expenseRoles).map(([v,label])=>'<option value="'+v+'" '+(v===(raw.role||'other')?'selected':'')+'>'+label+'</option>').join('')}</select></label>`:''}
        <div class="ae-money">
          <label>${title}日期<input type="date" data-date min="1900-01-01" max="${day}" value="${esc(raw.date)}"></label>
          <label>${name}<input data-amount inputmode="decimal" placeholder="${sale?'未出售填 0':'0.00'}" maxlength="15" value="${esc(raw.amount)}"></label>
          <label>币种<input data-code list="ae-codes" autocapitalize="characters" maxlength="3" value="${esc(raw.currency||base)}"></label>
          <label class="ae-wide" data-rate-label><span></span><input data-rate inputmode="decimal" maxlength="20" value="${esc(raw.rate)}" placeholder="自动取价，可填实际汇率"></label>
        </div>
        ${extra?`<label class="ae-check"><input type="checkbox" data-included ${raw.included?'checked':''}>已含在购入价格内，不重复累加</label>`:''}
        <div class="ae-association">
          <button type="button" data-pick aria-haspopup="dialog">${icon('link')}关联流水</button>
          <small></small>
        </div>
        <div class="ae-refs"></div>
        ${kind==='purchase'?`<label class="ae-check" data-separate><input type="checkbox" data-standalone ${raw.standalone?'checked':''}>购价单独记录，无需关联流水</label>`:''}
        <label class="ae-check" data-bundle hidden><input type="checkbox" ${raw.bundleVerified?'checked':''}>已核对多笔购入流水，未重复包含分期本金</label>
        <label class="ae-check" data-sync-label><input type="checkbox" data-sync ${raw.sync?'checked':''}>以关联流水的金额计算</label>`
      const find=s=>container.querySelector(s)
      const amount=find('[data-amount]'),currency=find('[data-code]'),date=find('[data-date]')
      const rate=find('[data-rate]'),sync=find('[data-sync]'),label=find('[data-label]')
      const code=()=>currency.value.trim().toUpperCase()
      function updateCurrency(){
        const c=code()
        find('[data-rate-label]').hidden=c==='CNY'||!c
        find('[data-rate-label] span').textContent='1 '+c+' 折合人民币'
        if(kind==='purchase')$('[data-target]').textContent='目标日均成本'+(c?'（'+c+'）':'')
      }
      function totals(){
        const sums=new Map()
        for(const id of ids){
          const row=bills.get(id)
          if(valid(row,sale))sums.set(row.币种,(sums.get(row.币种)||0)+cents(row)*(row.类型==='退款'?-1:1))
        }
        return sums
      }
      if(extra){
        const role=find('[data-role]'),included=find('[data-included]')
        role.onchange=()=>{
          if(role.value==='installment')included.checked=true
          else if(included.disabled)included.checked=!!raw.included&&raw.role!=='installment'
          included.disabled=role.value==='installment'
        }
        role.onchange()
      }
      const checkLinks=()=>api.evidence(ids,sale,code(),field('target').value.trim()?$('[data-purchase] [data-code]').value.trim().toUpperCase():null)
      function renderLinks(){
        find('.ae-refs').innerHTML=ids.map(id=>{
          const r=bills.get(id)
          const text=valid(r,sale)?[r.日期,r.类型,rowName(r)].join(' · '):'原流水缺失或状态已变'
          const value=valid(r,sale)?(r.类型==='退款'?'−':'')+rowAmount(r):''
          return `<div><span title="${esc(text)}">${esc(text)}</span><b>${esc(value)}</b><button type="button" data-unlink="${esc(id)}" aria-label="解除关联 ${esc(text)}">${icon('close')}</button></div>`
        }).join('')
        if(ids.length>1){
          const summary=document.createElement('small')
          summary.textContent='流水净额  '+[...totals()].map(([c,n])=>fmt(n,c)).join('  ·  ')
          find('.ae-refs').append(summary)
        }
        const suggested=candidates.filter(id=>valid(bills.get(id),sale)&&!ids.includes(id)).length
        find('.ae-association small').textContent=[ids.length?'已关联 '+ids.length+' 笔':'',suggested?suggested+' 笔候选':''].filter(Boolean).join(' · ')
        find('[data-sync-label]').hidden=!ids.length
        const {refundIssue}=checkLinks()
        sync.disabled=!!refundIssue
        if(!ids.length||refundIssue)sync.checked=false
        if(refundIssue){
          const notice=document.createElement('small')
          notice.setAttribute('role','status')
          notice.textContent=refundIssue+'。保留原金额和关联记录，核对支出后可启用同步。'
          find('.ae-refs').append(notice)
        }
        if(kind==='purchase'){
          find('[data-separate]').hidden=!!ids.length
          const bundle=find('[data-bundle]')
          bundle.hidden=ids.filter(id=>bills.get(id)?.类型==='支出').length<2
          if(bundle.hidden||JSON.stringify(ids)!==JSON.stringify(raw.links))bundle.querySelector('input').checked=false
        }
      }
      const entry={container,sale,ids:()=>ids,read(){
        const text=amount.value.trim()
        const value=Number(text)
        const fail=(msg,el)=>{problem(msg,el);return null}
        if(label&&!label.value.trim())return fail('请填写这笔费用的名称。',label)
        if(date.validity.badInput||((date.value||!extra)&&(!iso(date.value)||date.value<'1900-01-01'||date.value>day)))return fail('请检查'+title+'日期，不能晚于今天。',date)
        if(!/^\d{1,12}(\.\d{1,2})?$/.test(text|| (sale?'0':''))||extra&&value<=0)return fail('请检查'+name+'，金额最多保留两位小数。',amount)
        if(!/^[A-Z]{3}$/.test(code()))return fail('请输入三位币种代码，如 CNY、USD。',currency)
        const actual=code()==='CNY'?'':rate.value.trim()
        if(actual&&!fx.validRate(actual))return fail('请填写有效汇率，或留空自动取价。',rate)
        if(sync.checked){
          const {invalid,refundIssue}=checkLinks()
          if(invalid)return fail('请先解除不可用的流水，或取消金额同步。',sync)
          if(refundIssue)return fail(refundIssue+'，请核对流水或取消金额同步。',sync)
        }
        const data={...raw,amount:value,date:date.value,currency:code(),rate:actual,links:[...ids],sync:sync.checked}
        if(kind==='purchase')data.standalone=!ids.length&&find('[data-standalone]').checked
        if(kind==='purchase')data.bundleVerified=find('[data-bundle] input').checked
        if(extra)Object.assign(data,{name:label.value.trim(),role:find('[data-role]').value,included:find('[data-included]').checked})
        return data
      }}
      parts.add(entry)
      currency.oninput=updateCurrency
      currency.onchange=()=>{currency.value=code();updateCurrency();renderLinks()}
      find('.ae-refs').onclick=e=>{
        const btn=e.target.closest('[data-unlink]')
        if(!btn)return
        ids=ids.filter(id=>id!==btn.dataset.unlink)
        renderLinks()
      }
      find('[data-pick]').onclick=()=>{
        const used=owners(a.id)
        for(const other of parts)if(other!==entry&&!other.container.hidden)for(const id of other.ids())used.set(id,'本设备的其他记录')
        pickBills({ids,candidates,sale,used,title,amount:Math.round(+amount.value*100),code:code(),date:date.value,apply(next){
          ids=next
          const charges=ids.map(id=>bills.get(id)).filter(r=>valid(r,sale)&&r.类型!=='退款')
          const first=charges[0],sums=totals()
          if(!amount.value&&first&&sums.size===1&&!checkLinks().invalid){
            // Keep the gross amount as a fallback if a linked bill changes.
            amount.value=(charges.reduce((n,row)=>n+cents(row),0)/100).toFixed(2)
            date.value=first.日期
            currency.value=first.币种
            rate.value=ids.length===1?first.汇率||'':''
            sync.checked=true
            updateCurrency()
          }
          renderLinks()
        }})
      }
      renderLinks()
      updateCurrency()
      return entry
    }
    const purchase=part($('[data-purchase]'),{...a,amount:a.price,date:a.date||day},'purchase')
    const disposal=part($('[data-sale]'),{amount:a.end?a.sale:'',currency:a.saleCurrency,rate:a.saleRate,date:a.end,
      links:a.saleLinks,sync:a.saleSync,candidates:a.saleCandidates},'sale')
    const additions=$('#ae-additions')
    const updateExtras=()=>{additions.querySelector('summary small').textContent=parts.size>2?(parts.size-2)+' 笔':''}
    function addExtra(seed){
      const box=document.createElement('div')
      box.className='ae-extra'
      $('[data-extras]').append(box)
      const expense=part(box,seed,'extra')
      box.querySelector('[data-remove]').onclick=()=>{
        parts.delete(expense)
        box.remove()
        updateExtras()
      }
      updateExtras()
      return box
    }
    for(const extra of a.extras||[])addExtra(extra)
    $('[data-add]').onclick=()=>{
      additions.open=true
      const box=addExtra({date:day,currency:$('[data-code]').value})
      box.querySelector('[data-label]').focus()
    }
    status.value=a.end?'retired':a.idle?'idle':'active'
    status.onchange=()=>{
      disposal.container.hidden=status.value!=='retired'
      const end=disposal.container.querySelector('[data-date]')
      if(!disposal.container.hidden&&!end.value)end.value=day
    }
    status.onchange()
    favorite.onclick=()=>favorite.setAttribute('aria-pressed',favorite.getAttribute('aria-pressed')!=='true')
    $('[data-close]').onclick=$('[data-cancel]').onclick=close
    if(existing)$('[data-delete]').onclick=()=>{
      if(!confirm('删除「'+a.name+'」及其费用记录？关联的账单流水会保留。'))return
      bookStore.change(()=>{if(api.remove(a.id,expected))close()},form,message=>problem(message))
    }
    setupImage(form,a,problem)
    form.onsubmit=e=>{
      e.preventDefault()
      const title=field('name').value.trim(),category=field('category').value.trim()
      const warranty=field('warranty').value,goal=field('target').value.trim()
      if(!title)return problem('请填写设备名称。',field('name'))
      if(!category)return problem('请选择或填写分类。',field('category'))
      const buy=purchase.read()
      if(!buy)return
      const retired=status.value==='retired',sell=retired?disposal.read():null
      if(retired&&!sell)return
      if(sell&&sell.date<buy.date)return problem('退役日期不能早于购入日期。',disposal.container.querySelector('[data-date]'))
      if(field('warranty').validity.badInput||warranty&&(!iso(warranty)||warranty<buy.date))return problem('保修到期日不能早于购入日期。',field('warranty'))
      if(goal&&!/^\d{1,10}(\.\d{1,3})?$/.test(goal))return problem('日均目标最多保留三位小数。',field('target'))
      const extras=[]
      for(const item of parts)if(item!==purchase&&item!==disposal){
        const data=item.read()
        if(!data)return
        if(data.role==='installment'&&buy.sync)return problem('分期本金已包含在总购价。请保留总价并关闭购入流水金额同步，或直接在购入项关联全部分期。',item.container.querySelector('[data-role]'))
        extras.push(data)
      }
      const next={...a,name:title,category,finish:field('finish').value.trim(),price:buy.amount,currency:buy.currency,date:buy.date,rate:buy.rate,links:buy.links,sync:buy.sync,standalone:buy.standalone,bundleVerified:buy.bundleVerified,
        end:sell?.date||'',sale:sell?.amount||0,saleCurrency:sell?.currency||'',saleRate:sell?.rate||'',saleLinks:sell?.links||[],
        saleSync:sell?.sync||false,extras,warranty,target:Number(goal),favorite:favorite.getAttribute('aria-pressed')==='true',
        idle:status.value==='idle',note:field('note').value.trim(),tags:[...new Set(field('tags').value.split(/[,，、]/).map(t=>t.trim()).filter(Boolean))]}
      if(next.tags.some(t=>t.length>80))return problem('每个标签最多 80 个字符。',field('tags'))
      const used=owners(a.id)
      for(const id of links(next)){
        if(used.has(id)&&!links(a).includes(id))return problem('有流水已关联「'+used.get(id)+'」，请勿重复关联。')
        used.set(id,next.name)
      }
      if(!retired&&a.end&&(a.sale||a.saleLinks?.length)&&!confirm('恢复使用会清除设备的转卖记录，原账单会保留。继续吗？'))return
      bookStore.change(()=>{if(api.save(next,expected))close()},form,message=>problem(message))
    }
    editor.showModal()
  }
  function setupImage(form,draft,problem){
    const pick=form.querySelector('[data-photo]'),file=form.querySelector('input[type=file]')
    const clear=form.querySelector('[data-clear-photo]'),save=form.querySelector('[type=submit]')
    function paint(){
      pick.querySelector('span').innerHTML=api.art(draft)
      clear.hidden=!draft.photo
    }
    paint()
    pick.onclick=()=>file.click()
    clear.onclick=()=>{draft.photo='';paint()}
    file.onchange=async()=>{
      const chosen=file.files[0]
      file.value=''
      if(!chosen)return
      if(!['image/jpeg','image/png','image/webp'].includes(chosen.type)||chosen.size>16*1024*1024)return problem('请选择 16 MB 以内的 JPEG、PNG 或 WebP 图片。')
      const url=URL.createObjectURL(chosen)
      pick.disabled=clear.disabled=save.disabled=true
      try{
        const img=new Image()
        img.src=url
        await img.decode()
        const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
        const ratio=Math.min(1,560/Math.max(img.naturalWidth,img.naturalHeight))
        canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio))
        canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio))
        ctx.fillStyle='#fff'
        ctx.fillRect(0,0,canvas.width,canvas.height)
        ctx.drawImage(img,0,0,canvas.width,canvas.height)
        for(const quality of [.88,.74,.55]){
          const data=canvas.toDataURL('image/jpeg',quality)
          if(data.length<150000&&data.startsWith('data:image/jpeg;base64,')){
            draft.photo=data
            paint()
            return
          }
        }
        throw Error()
      }catch{
        if(form.isConnected)problem('无法读取图片，请换一张清晰的商品图。')
      }finally{
        URL.revokeObjectURL(url)
        pick.disabled=clear.disabled=save.disabled=false
      }
    }
  }
  return {open,close}
}
