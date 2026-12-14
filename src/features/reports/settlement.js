function openSettlement({year,years,current,save,clear}){
  const dialog=document.createElement('dialog')
  dialog.className='settlement'
  dialog.setAttribute('aria-labelledby','st-title')
  dialog.setAttribute('aria-describedby','st-note')
  dialog.innerHTML=`
    <form novalidate>
      <header>
        <h2 id="st-title">年度投资结算</h2>
        <button type="button" class="st-close" aria-label="关闭">×</button>
      </header>
      <p id="st-note">填写全年投资净收益，包含明细中已记的收益和亏损。年度汇总只补差额，不重复计入。</p>
      <div class="st-period">
        <label>结算年度 <select name="year"></select></label>
        <span class="st-state"></span>
      </div>
      <label for="st-amount">全年投资净收益 · 人民币</label>
      <div class="st-field">
        <span aria-hidden="true">¥</span>
        <input id="st-amount" name="amount" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00"
          aria-describedby="st-format st-error" required autofocus>
        <button type="button" class="st-sign" aria-label="切换正负号">±</button>
      </div>
      <p id="st-format">盈利填正数，亏损填负数，持平填 0。最多两位小数。</p>
      <div class="st-preview" aria-live="polite" aria-atomic="true">
        <div>明细已记净收益 <b class="st-recorded"></b></div>
        <div>年度结算差额 <b class="st-delta"></b></div>
        <p class="st-result"></p>
      </div>
      <p id="st-error" role="alert"></p>
      <footer>
        <button type="button" class="st-clear">撤销结算</button>
        <button type="button" class="st-cancel">取消</button>
        <button type="submit" class="st-save">保存结算</button>
      </footer>
    </form>`
  const get=selector=>dialog.querySelector(selector)
  const form=get('form'), period=get('select'), input=get('input'), error=get('#st-error')
  for(const y of years)period.add(new Option(y+' 年',y))
  period.value=year
  const drafts=new Map()
  const money=new Intl.NumberFormat('zh-CN',{style:'currency',currency:'CNY',signDisplay:'exceptZero'})
  const format=cents=>money.format(cents/100)
  const normalize=()=>input.value.normalize('NFKC').trim().replace(/^−/,'-')
  function parse(){
    // 用十进制字符串拼接整数分，避免浮点乘法误差。
    const value=normalize()
    if(!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(value))return null
    const [whole,decimals='']=value.replace(/,/g,'').split('.')
    const cents=Number(whole+decimals.padEnd(2,'0'))
    return Number.isSafeInteger(cents)&&Math.abs(cents)<=99999999999999?cents:null
  }
  let snapshot
  function preview(){
    error.textContent=''
    input.removeAttribute('aria-invalid')
    drafts.set(period.value,input.value)
    const amount=parse()
    const diff=amount===null?null:amount-snapshot.recorded
    const valid=Number.isSafeInteger(diff)
    const delta=get('.st-delta')
    delta.textContent=valid?format(diff):'—'
    delta.classList.toggle('st-positive',valid&&diff>0)
    delta.classList.toggle('st-negative',valid&&diff<0)
    get('.st-result').textContent=valid?
      (diff===0?'明细与结算一致，无需补差。':'')+period.value+' 年投资净收益将按 '+format(amount)+' 计入。':
      (normalize()?'请检查金额，最多保留两位小数。':'填写金额后可预览差额。')
    return valid?amount:null
  }
  function load(){
    snapshot=current(period.value)
    const settled=snapshot.amount!=null
    get('.st-state').textContent=settled?'已结算 '+format(snapshot.amount):'未结算'
    get('.st-clear').hidden=!settled
    get('.st-clear').title='撤销后仅计入该年度明细已记净收益'
    get('.st-recorded').textContent=format(snapshot.recorded)
    input.value=drafts.get(period.value)??(settled?(snapshot.amount/100).toFixed(2):'')
    preview()
  }
  const close=()=>dialog.close()
  function finish(ok){
    if(ok)close()
    else error.textContent='未保存更改，请重试。'
  }
  period.onchange=load
  input.oninput=preview
  get('.st-sign').onclick=()=>{
    const value=normalize()
    input.value=value.startsWith('-')?value.slice(1):'-'+value.replace(/^\+/,'')
    preview()
    input.focus()
  }
  get('.st-cancel').onclick=get('.st-close').onclick=close
  function submit(amount){
    const y=period.value
    bookStore.change(()=>{
      if(y===period.value)finish(amount===null?clear(y):save(y,amount))
    },form,message=>{error.textContent=message})
  }
  get('.st-clear').onclick=()=>submit(null)
  form.onsubmit=e=>{
    e.preventDefault()
    const amount=preview()
    if(amount===null){
      input.setAttribute('aria-invalid','true')
      error.textContent='请输入有效金额，最多保留两位小数。'
      input.focus()
      return
    }
    submit(amount)
  }
  dialog.addEventListener('close',()=>{
    window.removeEventListener('hashchange',close)
    dialog.remove()
  },{once:true})
  load()
  document.body.append(dialog)
  dialog.showModal()
  window.addEventListener('hashchange',close)
  input.select()
}
