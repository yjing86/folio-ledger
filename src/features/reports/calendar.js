  function spendCalendar(data){
    const [year,month]=data.period.split('-').map(Number)
    const length=new Date(Date.UTC(year,month,0)).getUTCDate()
    const start=(new Date(Date.UTC(year,month-1,1)).getUTCDay()+6)%7
    const days=Array.from({length},()=>({net:0,count:0}))
    for(const r of data.current.rows){
      if(bucket(r)!=='expense'||!r.日期.startsWith(data.period+'-'))continue
      const day=Number(r.日期.slice(-2))
      if(day<1||day>data.days||!days[day-1])continue
      days[day-1].net-=signed(r)
      days[day-1].count++
    }
    const peak=Math.max(0,...days.map(d=>d.net))
    const hasRefund=days.some(d=>d.net<0)
    const initial=peak?days.findIndex(d=>d.net===peak):days.findIndex(d=>d.count)
    const legend='<span class="mc-key" aria-hidden="true">'+(hasRefund?'<i class="mc-refund"></i>净退款　':'')+
      '少'+[1,2,3,4,5].map(level=>'<i class="mc-level-'+level+'"></i>').join('')+'多</span>'
    const week=Array.from('一二三四五六日',d=>'<span aria-hidden="true">'+d+'</span>').join('')
    const tiles=days.map(({net,count},i)=>{
      const d=i+1,style=i===0?' style="grid-column:'+ (start+1)+'"':''
      const day=month+' 月 '+d+' 日'
      if(!count)return '<span class="mc-blank'+(d>data.days?' mc-future':'')+'"'+style+
        ' aria-label="'+day+(d>data.days?'，未到日期':'，暂无支出记录')+'">'+d+'</span>'
      // A square-root scale keeps small everyday purchases visible in tuition months.
      const level=net<0?'mc-refund':'mc-level-'+(peak?Math.round(4*Math.sqrt(net/peak))+1:1)
      const amount=net<0?'净退款 '+cash(-net):'净支出 '+cash(net)
      const label=day+' · '+count+' 笔'
      return '<button type="button" class="'+level+'"'+style+' data-mc-day="'+d+'" data-mc-label="'+label+
        '" data-mc-amount="'+esc(amount)+'" aria-label="'+label+'，'+esc(amount)+'，查看明细" tabindex="'+
        (i===initial?0:-1)+'" data-active="'+(i===initial)+'">'+d+'</button>'
    }).join('')
    const readout=initial<0?'<div class="mc-status">本月暂无已折算的支出或退款</div>':
      '<button type="button" class="mc-status" aria-live="polite"><span></span><b></b></button>'
    return section('支出日历',legend,'<div class="mc-week">'+week+'</div>'+
      '<div class="mc-days" role="group" aria-label="'+year+' 年 '+month+' 月净支出，选择日期查看明细">'+
      tiles+'</div>'+readout,'mc-calendar')
  }

  function bindSpendCalendar(root,data,filters){
    const box=root.querySelector('.mc-calendar')
    if(!box)return
    const buttons=Array.from(box.querySelectorAll('[data-mc-day]'))
    const status=box.querySelector('button.mc-status')
    if(!status)return
    let active
    function select(b){
      if(active===b)return
      if(active){active.dataset.active='false';active.tabIndex=-1}
      active=b
      active.dataset.active='true'
      active.tabIndex=0
      status.firstElementChild.textContent=b.dataset.mcLabel
      status.lastElementChild.textContent=b.dataset.mcAmount+' ↗'
    }
    function open(b){
      view({...filters,flow:'expense',q:data.period+'-'+pad(+b.dataset.mcDay)})
    }
    select(buttons.find(b=>b.tabIndex===0))
    status.onclick=()=>open(active)
    for(const b of buttons){
      b.onfocus=()=>select(b)
      b.onpointerenter=e=>{if(e.pointerType!=='touch')select(b)}
      b.onclick=()=>open(b)
      b.onkeydown=e=>{
        const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key]
        if(!step&&e.key!=='Home'&&e.key!=='End')return
        e.preventDefault()
        const target=Number(b.dataset.mcDay)+step
        const next=e.key==='Home'?buttons[0]:e.key==='End'?buttons.at(-1):
          step>0?buttons.find(x=>+x.dataset.mcDay>=target):buttons.findLast(x=>+x.dataset.mcDay<=target)
        next?.focus({preventScroll:true})
      }
    }
  }
