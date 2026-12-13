  function rewardView(){
    const root=el('reward-body')
    const paid=active.filter(r=>r.类型==='收入'&&(r.分类==='银行奖励'||(r.分类==='返现奖励'&&pack.rewards[r.id])))
      .sort((a,b)=>b.日期.localeCompare(a.日期))
    const usd=paid.filter(r=>r.币种==='USD'),other=paid.filter(r=>r.币种!=='USD')
    const quoted=new Map(paid.map(r=>[r.id,fx.quote(r,'CNY')]))
    const missingRate=paid.filter(r=>!quoted.get(r.id))
    const converted=list=>sum(list,r=>quoted.get(r.id)?.value||0)
    const open=list=>view({ids:new Set(list.map(r=>r.id)),base:'CNY'})
    const estimated=usd.filter(r=>r.奖励说明?.includes('估算')).length
    const taxed=usd.filter(r=>pack.rewards[r.id]?.扣税百分比>0)
    const withheld=r=>{
      const receipt=pack.rewards[r.id]
      const grossCents=Math.round(receipt.税前*100)
      return Math.round(grossCents*receipt.扣税百分比/100)
    }
    const stat=(title,value,caption)=>'<button class="box"><small>'+title+'</small><b>'+value+'</b><small>'+caption+'</small></button>'
    root.innerHTML='<div class="stats">'+
      stat('美元到账',fmt(sum(usd),'USD'),usd.length+' 笔'+(estimated?' · 含 '+estimated+' 笔估算':''))+
      stat('全部奖励折合人民币',paid.length>0&&paid.length===missingRate.length?'待折算':fmt(converted(paid)),
        missingRate.length?missingRate.length+' 笔缺汇率，暂未计入':'含全部币种 · '+paid.length+' 笔')+
      stat('已知预扣税',taxed.length?fmt(sum(taxed,withheld),'USD'):'—',taxed.length?'按原凭证 · 已扣除':'暂无预扣税记录')+'</div>'
    root.querySelectorAll('.stats button').forEach((b,i)=>{
      const list=[usd,paid,taxed][i]
      b.disabled=!list.length
      b.onclick=()=>open(list)
    })
    if(!paid.length){root.insertAdjacentHTML('beforeend',empty('暂无已到账奖励'));return}
    function addList(list,title){
      const box=document.createElement('section')
      box.className='box reward-list'
      const missing=list.some(r=>!quoted.get(r.id))
      box.innerHTML='<header><h2>'+title+'</h2><small>'+(missing?'部分待折算':'折合 '+fmt(converted(list)))+'</small></header>'
      for(const r of list){
        const q=quoted.get(r.id),receipt=pack.rewards[r.id]
        const b=document.createElement('button')
        b.className='bonusRow'
        b.dataset.bank=receipt?.银行||r.商户||r.备注||r.分类
        b.dataset.amount=r.金额
        const note=[r.日期]
        if(r.币种!=='CNY')note.push(q?'1 '+r.币种+' ≈ ¥'+q.rate+(q.date!==r.日期?'（'+q.date+'）':q.source==='手填'?'（手填）':''):'待折算')
        const detail=[]
        if(taxed.includes(r)){
          detail.push('税前 '+fmt(Math.round(receipt.税前*100),'USD')+' · 预扣 '+receipt.扣税百分比+'%（'+fmt(withheld(r),'USD')+'）')
          if(receipt.预扣税状态)detail.push(receipt.预扣税状态)
          if(cents(r)!==Math.round(receipt.确认到账*100))detail.push('到账额已修改，税款沿用原凭证')
        }
        if(r.奖励说明)detail.push(r.奖励说明)
        b.innerHTML='<span><strong>'+esc(r.商户||r.备注||r.分类)+'</strong><small>'+esc(note.join(' · '))+'</small>'+
          (detail.length?'<small>'+esc(detail.join(' · '))+'</small>':'')+'</span>'+
          '<span><b class="gain">'+(r.奖励说明?.includes('估算')?'≈ ':'')+fmt(cents(r),r.币种)+'</b><small>'+
          (r.币种!=='CNY'&&q?fmt(q.value)+' · ':'')+'已到账 ↗</small></span>'
        b.onclick=()=>open([r])
        box.append(b)
      }
      root.append(box)
      return [...box.querySelectorAll('.bonusRow')]
    }
    if(usd.length)buildRewardDial(addList(usd,'美元奖励与返现'))
    if(other.length)addList(other,other.every(r=>r.币种==='CNY')?'人民币奖励':'其他币种奖励')
  }
