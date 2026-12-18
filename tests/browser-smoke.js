// Optional Playwright CLI scenario. Run from a loopback demo tab only.
async page=>{
  const base=new URL(page.url())
  const assert=(ok,label)=>{if(!ok)throw Error(label)}
  assert(base.protocol==='http:'&&base.hostname==='127.0.0.1'&&base.pathname==='/'&&
    await page.locator('#demoFlag').isVisible(),'Open the demo server before running the smoke test')
  const context=await page.context().browser().newContext({
    viewport:{width:390,height:844},timezoneId:'Asia/Shanghai',colorScheme:'light',reducedMotion:'reduce'
  })
  try{
    // The smoke test exercises offline behavior and never changes the original tab.
    await context.route('**/*',route=>new URL(route.request().url()).origin===base.origin
      ?route.continue():route.abort())
    const tab=await context.newPage(),errors=[]
    tab.setDefaultTimeout(4000)
    tab.on('pageerror',e=>errors.push(e.message))
    const $=selector=>tab.locator(selector)
    await tab.goto(base.origin+'/#today')
    await $('#demoFlag').waitFor()
    await $('.fl-grid .fl-timeline').waitFor()
    await $('.fl-grid .fl-trend').waitFor()
    await $('#fl-journal .fl-context').waitFor()
    assert(await $('.fl-grid .fl-decision').count()===3,'Daily decisions are hidden')
    const runState={schedule:'ready',receipt:{day:'2031-03-01',state:'missing'}}
    await tab.route('**/portal/readiness',r=>r.fulfill({json:runState}))
    await $('#fl-refresh').click()
    await tab.waitForFunction(()=>document.querySelector('#fl-sources span')?.textContent==='晨检待核')
    await $('#fl-sources').click()
    const receipt=$('#fl-sources-list [data-source="晨间任务"]')
    assert((await receipt.innerText()).includes('补跑今天'),'Missing catch-up hint')
    runState.receipt.state='recorded'
    runState.snapshot={state:'delayed',asOf:'2031-03-01T00:00:00Z'}
    await $('#fl-recheck').click()
    await receipt.locator('strong',{hasText:'已有回执'}).waitFor()
    assert(await $('#fl-sources-list [data-source]').first().getAttribute('data-source')==='手机查询',
      'A stalled phone publication should precede healthy sources')
    for(const width of [320,390,960]){
      await tab.setViewportSize({width,height:690})
      const aligned=await $('#fl-inspect').evaluate(el=>{
        const badges=Array.from(el.querySelectorAll('[data-source] strong'),n=>n.getBoundingClientRect().right)
        const refresh=el.querySelector('#fl-recheck').getBoundingClientRect()
        return el.scrollWidth<=el.clientWidth+1 && refresh.bottom<el.getBoundingClientRect().bottom &&
          Math.max(...badges)-Math.min(...badges)<=1
      })
      assert(aligned,'Inconsistent status column or hidden refresh control at '+width)
    }
    await tab.setViewportSize({width:390,height:844})
    await tab.keyboard.press('Escape')
    await tab.unroute('**/portal/readiness')
    await $('#fl-edit').click()
    await tab.waitForFunction(()=>!document.querySelector('#fl-save').disabled)
    assert(!await $('#fl-note').isVisible(),'Notes must not appear in a demo workspace')
    await tab.keyboard.press('Escape')
    // Exercise an opt-in note preview with a synthetic capability and local data.
    let previews=0,draft='Before'
    await tab.route('**/portal/focus',route=>{
      if(route.request().method()==='PUT')draft=route.request().postDataJSON().text
      return route.fulfill({json:{text:draft,previewNotes:true}})
    })
    await tab.route('**/portal/selected-note',route=>{
      previews++
      return route.fulfill({json:{state:'preview',text:'After <em>text</em>'+'x'.repeat(500)}})
    })
    await $('#fl-edit').click()
    await $('#fl-note summary').click()
    assert(previews===0,'A preview was requested on opening the editor')
    await $('#fl-note-read').click()
    await $('#fl-note-preview').waitFor()
    assert(previews===1&&await $('#fl-note-add').isDisabled(),'Long note could replace a draft')
    await $('#fl-note-preview').evaluate(el=>{
      el.setSelectionRange(0,5)
      el.dispatchEvent(new Event('select'))
    })
    await $('#fl-note-add').click()
    assert(draft==='Before'&&await $('#fl-note-preview').inputValue()==='','Incorrect preview cleanup or early save')
    await $('#fl-save').click()
    await tab.waitForFunction(()=>!document.querySelector('#fl-save').disabled)
    assert(draft==='Before\nAfter','Only the selected excerpt should be appended')
    await tab.keyboard.press('Escape')
    await tab.unroute('**/portal/focus')
    await tab.unroute('**/portal/selected-note')
    const firstRead='.fl-grid [data-read="0"]'
    await $(firstRead).click()
    await $(firstRead+'[aria-pressed=true]').waitFor()
    await $('.fl-grid [data-result="0"]').click()
    // Exercise a real contended lock and immediately close the dialog.
    await tab.evaluate(()=>new Promise(done=>{
      navigator.locks.request('orbit:demo:edit',()=>new Promise(unlock=>{
        window.finishWrite=unlock
        done()
      }))
    }))
    await $('.ob-result[open] fieldset button').nth(1).click()
    await tab.keyboard.press('Escape')
    assert(await $('.ob-result[open]').isVisible(),'Saving an outcome was interrupted')
    await tab.evaluate(()=>window.finishWrite())
    await $('.ob-result[open]').waitFor({state:'detached'})
    assert(!await $(firstRead).count(),'Resolved suggestion still occupies Today')
    await tab.reload()
    await $('#fl-archive').waitFor()
    await $('.fl-grid .fl-decision').first().waitFor()
    assert(!await $(firstRead).count(),'Resolved suggestion returned on reload')
    await $('#fl-archive').click()
    const oldResult=$('#fl-issues [data-result="0"]').first()
    assert(await oldResult.innerText()==='已完成','Lost the saved outcome')
    await oldResult.click()
    await $('.ob-result[open] fieldset button').first().click()
    await tab.waitForFunction(()=>document.querySelector('.ob-result[open] fieldset button')?.getAttribute('aria-pressed')==='true')
    await tab.keyboard.press('Escape')
    await $('.ob-result[open]').waitFor({state:'detached'})
    await tab.keyboard.press('Escape')
    await $(firstRead+'[aria-pressed=true]').waitFor()
    assert(await $('.fl-grid [data-result="0"]').innerText()!=='已完成','Reopening did not restore the action')
    assert(await $('#fl-journal').count()===1,'Duplicated live meal tile')
    await $('#ob-more').click()
    assert(await $('#ob-modules a:visible').count()===3,'Missing compact navigation item')
    assert(await $('#ob-more-count').textContent()===await $('#badge').textContent(),'Stale badge')
    await tab.keyboard.press('Escape')
    assert(await tab.evaluate(()=>document.activeElement.id)==='ob-more','Lost keyboard focus')

    const command=$('#folio-commands input')
    await tab.keyboard.press('Control+k')
    await command.fill('５／２４')
    assert(await $('#ob-results [aria-selected=true] span').textContent()==='开卡计划','Search normalization')
    await command.dispatchEvent('compositionstart')
    await command.press('Enter')
    assert(await command.isVisible(),'Command fired during text composition')
    await command.dispatchEvent('compositionend')
    await command.fill('还款')
    await command.press('Enter')
    await $('#payments.active').waitFor()
    assert(!await $('#fees').isVisible(),'Both panels visible on phone')
    if(await $('#noticeToggle').isVisible()){
      await $('#noticeToggle').click()
      await $('#checkNotices').waitFor()
      await $('#noticeToggle').click()
      await $('#checkNotices').waitFor({state:'hidden'})
    }
    const pendingFilter=$('#pending')
    await pendingFilter.check()
    await $('#jump [data-panel="fees"]').click()
    await tab.reload()
    await $('#fees.active').waitFor()
    assert(await pendingFilter.isChecked(),'Pending-only preference lost on reload')
    assert(!await $('#fees .entry:visible input[type=checkbox]:checked').count(),'Completed fee in pending list')
    await pendingFilter.uncheck()
    await tab.reload()
    await $('#fees.active').waitFor()
    assert(!await pendingFilter.isChecked(),'Cleared pending filter came back')
    const period=await $('#period').inputValue()
    await $('#prev').click()
    assert(await $('#period').inputValue()!==period,'Calendar did not move')
    await $('#now').click()
    assert(await $('#period').inputValue()===period,'Current period did not return')

    await tab.keyboard.press('Control+k')
    await command.fill('社区超市')
    await command.press('Enter')
    await $('#ld-q').waitFor()
    assert(await $('#ld-q').inputValue()==='社区超市','Ledger search handoff')
    await $('#ld-q').fill('')
    await $('#ld-totals-toggle').press('Enter')
    await $('#ld-summary').waitFor()
    await $('#ld-totals-toggle').click()
    await $('#ld-filter').click()
    await $('#ld-categoryGroup').selectOption({index:1})
    await $('#ld-category').selectOption({index:1})
    await $('#ld-filter').click()
    await $('#ld-chips .ld-scope-chip').first().click()
    assert(!await $('#ld-category').inputValue(),'Stale dependent category')
    await $('#ld-q').fill('no-match-demo-fixture')
    await $('#ledger .ld-empty:visible').first().waitFor()
    assert(await $('#ld-export').isDisabled(),'Export enabled without results')
    await $('#ld-filter').click()
    await $('#ld-type').selectOption('expense')
    await $('#ld-year').selectOption({index:1})
    const pickedYear=await $('#ld-year').inputValue()
    await tab.reload()
    await $('#ld-type').waitFor()
    assert(await $('#ld-type').inputValue()==='expense'&&await $('#ld-year').inputValue()===pickedYear,'Ledger filters reset after reload')
    assert(!await $('#ld-q').inputValue(),'A search became a permanent filter')
    await $('#ld-reset').click()
    await tab.reload()
    assert(!await $('#ld-type').inputValue()&&!await $('#ld-year').inputValue(),'Cleared filters reappeared')
    await $('#ld-filter').click()

    // Display filters persist on this origin. No typed keyword or record is stored.
    await tab.goto(base.origin+'/#home')
    await $('#fn-month').selectOption('01')
    await $('#home .fn-unit').selectOption('ALL-USD')
    await tab.reload()
    assert(await $('#fn-month').inputValue()==='01'&&await $('#home .fn-unit').inputValue()==='ALL-USD','Overview filters reset')
    await $('#fn-month').selectOption('')
    await $('#home .fn-unit').selectOption('ALL-CNY')
    await tab.goto(base.origin+'/#investments')
    await $('#mr-baseline').selectOption('6')
    await $('[aria-label="月报月份"]').selectOption('01')
    await tab.reload()
    assert(await $('#mr-baseline').inputValue()==='6'&&await $('[aria-label="月报月份"]').inputValue()==='01','Report period reset')
    await $('[data-report="year"]').click()
    await tab.reload()
    await $('#annual-view').waitFor()
    await $('[data-report="month"]').click()
    if(await $('.mr-today').isEnabled())await $('.mr-today').click()
    await $('#mr-baseline').selectOption('12')
    await tab.goto(base.origin+'/#rewards')
    const rewardPeriod=$('[aria-label="奖励年份"]')
    await rewardPeriod.selectOption({index:1})
    const chosen=await rewardPeriod.inputValue()
    await tab.reload()
    assert(chosen&&await rewardPeriod.inputValue()===chosen,'Reward year reset')
    await rewardPeriod.selectOption('')
    const rewardUnit=$('#reward-tools .fn-unit')
    await rewardUnit.selectOption('USD')
    assert(await $('.rw-bank-head').count()===1&&!await $('.rw-banks').count(),'Single bank kept a redundant chart')
    assert(!await $('.rw-tax,.rw-raw').count()&&await $('.bonusRow').count()===1,'Single currency summary duplicates the receipt')
    await rewardUnit.selectOption('ALL-CNY')
    assert(await $('.rw-raw').count()===1,'Converted reward lost its original amount')

    // Keyboard events in the optional journal do not bubble to the outer app.
    if(await tab.evaluate(async()=>!!(await (await fetch('/portal/status')).json()).health)){
      await tab.goto(base.origin+'/#health/meals')
      await $('#health iframe.health-ready').waitFor({timeout:12000})
      const journal=tab.frameLocator('#health iframe')
      for(const chord of ['Meta+k','Control+k']){
        await journal.locator('#newMeal').focus()
        await tab.keyboard.press(chord)
        await $('#folio-commands[open] input').waitFor()
        await tab.keyboard.press('Escape')
      }
      await journal.locator('#newMeal').click()
      await journal.locator('dialog[open]').first().waitFor()
      await tab.keyboard.press('Meta+k')
      assert(!await $('#folio-commands').isVisible(),'Search interrupted a journal edit')
      await tab.keyboard.press('Escape')
    }
    const routes=['today','home','ledger','investments','cards','plan','points','rewards',
      'mail','mail/calendar','career','health','health/meals','assets','checks']
    const widths=[320,390,760,761,960,1280,1440]
    for(const route of routes){
      await tab.evaluate(value=>location.hash=value,route)
      await tab.waitForFunction(key=>!document.getElementById(key).hidden,
        route==='cards'?'wallet':route.split('/')[0])
      for(const width of widths){
        await tab.setViewportSize({width,height:width<700?812:880})
        const fits=await tab.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>{
          const doc=document.documentElement
          const nav=Array.from(document.querySelectorAll('#appnav .pages > *')).filter(el=>el.offsetWidth)
          resolve(doc.scrollWidth<=doc.clientWidth&&nav.every(el=>{
            const r=el.getBoundingClientRect()
            return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1
          }))
        })))
        assert(fits,'Overflow at '+route+' / '+width)
        if(width===390||width===1280){
          const small=await tab.evaluate(()=>Array.from(document.querySelectorAll(
            '.fl-links>:is(a,button),.fl-utils>button,button.fn-link,#ptSummary button,#expiryChecks .ptRow>a,#points button[data-action="ics"]'
          )).filter(el=>el.offsetWidth&&el.getBoundingClientRect().height<(innerWidth<=720?35:27)).map(el=>el.textContent))
          assert(!small.length,'Small touch targets at '+route+': '+small.join(', '))
        }
      }
    }
    await tab.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'})
    await tab.waitForFunction(()=>document.documentElement.dataset.mode==='dark')
    await tab.evaluate(()=>location.hash='today')
    const top=$('.fl-top')
    await top.waitFor()
    assert(await top.evaluate(node=>node.firstElementChild.matches('.fl-brief')),'Brief reading order')
    const layout=await top.evaluate(node=>{
      const a=node.firstElementChild.cloneNode(false), b=node.lastElementChild.cloneNode(false)
      a.hidden=b.hidden=false
      const holder=node.cloneNode(false)
      holder.style.visibility='hidden'
      holder.append(a,b)
      node.after(holder)
      const ok=a.getBoundingClientRect().left<b.getBoundingClientRect().left&&a.offsetWidth>b.offsetWidth
      holder.remove()
      return ok
    })
    assert(layout,'Brief should have the wider left column')
    // Replay a shorter edition, with the first action expired and a saved list.
    const custom=await tab.evaluate(async()=>(await (await fetch('/portal/briefings')).json())[0])
    custom.sections=[{title:'安排',cards:['item:0','item:1','item:2']},{title:'准备',cards:['block:0','meals']}]
    custom.blocks=[{type:'checklist',area:'life',title:'准备工作',source:'演示',body:'准备明天的资料。',
      rows:[{label:'带好资料',value:'出门前检查'}]}]
    custom.expires={'item:0':'2000-01-01T08:00+08:00'}
    custom.notes.meals.beforeMeal='晚餐'
    custom.notes.meals.title='调料分开装'
    custom.sections[1].cards.push('wellbeing')
    custom.notes.wellbeing={title:'留出活动时间',body:'按今晚的空闲时间安排活动。',source:'演示安排',
      options:[{label:'出门',body:'散步回家。'},{label:'在家',body:'起身收拾桌面。'}]}
    let measurement={asOf:custom.date,weight:{date:custom.date,value:62.67,samples:1},bodyFat:null}
    await tab.route('**/api/weight-context?*',r=>r.fulfill({json:measurement}))
    let occasions=['早餐']
    await tab.route('**/portal/health-summary?*',r=>r.fulfill({json:{meals:occasions?.length||0,
      diet:{day:custom.date,occasions,count:occasions?.length||0,known:0,days:3,sodiumDays:2,previousHigh:1}}}))
    await tab.route('**/portal/briefings',r=>r.fulfill({json:[custom]}))
    await tab.reload()
    const step='.fl-grid [data-step]'
    await $(step).check()
    await $('.fl-pick button').last().click()
    assert((await $('.fl-baseline').innerText()).includes('暂不判断'),'Single weight produced a trend')
    await tab.waitForFunction(()=>!document.querySelector('.fl-grid [data-step]')?.hasAttribute('aria-busy'))
    await tab.reload()
    await $(step+':checked').waitFor()
    await $('.fl-pick button[aria-pressed=true]').last().waitFor()
    assert((await $('.fl-plan').innerText())===custom.notes.wellbeing.options[1].body,'Lost the local activity choice')
    assert(!await tab.evaluate(()=>JSON.stringify(localStorage).includes('62.67')), 'Local measurement persisted in browser settings')
    const refreshMeal=async list=>{
      occasions=list
      await Promise.all([tab.waitForResponse(r=>r.url().includes('/portal/health-summary')),$('#fl-refresh').click()])
      await tab.waitForFunction(()=>!document.querySelector('#fl-refresh').hasAttribute('aria-busy'))
    }
    await $('#fl-journal .fl-context').waitFor()
    assert(await $('.fl-wellbeing h3').innerText()===custom.notes.wellbeing.title,'Missing activity advice')
    assert(await $('#fl-journal .fl-guidance b').innerText()===custom.notes.meals.title,'Missing meal advice')
    assert((await $('#fl-journal .fl-diet').innerText()).includes('有 2 天记录了钠，其中 1 天'),'Missing coverage for recorded days')
    await refreshMeal(['早餐','晚餐'])
    assert(!await $('#fl-journal .fl-context').count(),'A pre-dinner suggestion survived dinner')
    await refreshMeal(['早餐'])
    await $('#fl-journal .fl-context').waitFor()
    await refreshMeal(null)
    assert(!await $('#fl-journal .fl-context').count(),'Missing meal context treated as no meal')
    measurement.weight.averages={recent:62,previous:61,change:1}
    await refreshMeal([])
    assert((await $('.fl-baseline').innerText()).includes('暂不判断'),'Incomplete recent sample produced an average')
    measurement.weight.samples=3
    await refreshMeal([])
    assert((await $('.fl-baseline').innerText()).includes('124 斤'),'Missing supported trend')
    measurement.weight.date='2000-01-01'
    await refreshMeal([])
    assert(!await $('.fl-wellbeing').count(),'Stale measurement kept its panel')
    for(const [basis,label] of [['activity','活动安排'],['sleep','睡眠安排']]){
      custom.notes.wellbeing.basis=basis
      await refreshMeal([])
      assert((await $('.fl-body-title').innerText()).includes(label),'Missing independently supported advice')
      assert(!await $('.fl-measure,.fl-baseline').count(),'Stale measurement shown with independent advice')
      measurement.weight=null
    }
    custom.expires.wellbeing=custom.expires['item:0']
    await refreshMeal([])
    assert(!await $('.fl-wellbeing').count(),'Expired independent activity advice survived')
    delete custom.expires.wellbeing
    delete custom.notes.wellbeing.basis
    await tab.unroute('**/api/weight-context?*')
    await tab.unroute('**/portal/health-summary?*')
    assert(!await $(firstRead).count(),'Expired action remains on homepage')
    await $('#fl-archive').click()
    assert(await $('#fl-issues [data-step]').isDisabled(),'Archived list accepted edits')
    const archiveText=await $('#fl-issues').innerText()
    assert(!archiveText.includes('125.34 斤'),'Live measurement leaked into history')
    for(const text of [custom.notes.wellbeing.title,custom.notes.meals.title,custom.notes.wellbeing.options[1].body,custom.items[0].title,custom.moments[0].label,custom.notes.meals.body,'有效至']){
      assert(archiveText.includes(text),'History lost a dated detail')
    }
    await tab.keyboard.press('Escape')
    // No summary. Promote the next active action and keep a route back
    // to history even when the last visible action disappears.
    delete custom.summary
    custom.moments=[]
    await tab.reload()
    for(const n of [1,2]){
      await $('#fl-story [data-result="'+n+'"]').click()
      await $('.ob-result[open] fieldset button').nth(n===1?3:1).click()
      await tab.waitForFunction(()=>!document.querySelector('.ob-result[open] fieldset')?.disabled)
      await tab.keyboard.press('Escape')
      await $('.ob-result[open]').waitFor({state:'detached'})
    }
    await $('#fl-past').waitFor()
    assert(!await $('.fl-brief').isVisible(),'Finished suggestions left an empty hero')
    assert(await $(step+':checked').count()===1,'Recomposing the page lost checklist state')
    await tab.unroute('**/portal/briefings')
    // Keep a dated action through midnight without re-keying its outcome.
    const previous=new Date(Date.parse(custom.date+'T00:00Z')-86400000).toISOString().slice(0,10)
    const carry={date:previous,generatedAt:previous+'T08:00:00+08:00',
      items:[{area:'life',title:'核对出发站',body:'出发前确认车站。',source:'行程单'}],
      expires:{'item:0':new Date(Date.now()+3600000).toISOString()}}
    await tab.route('**/portal/briefings',r=>r.fulfill({json:[carry]}))
    await $('#fl-refresh').click()
    const carried=$('#fl-story [data-result]')
    await carried.waitFor()
    assert(await carried.getAttribute('data-day')===previous,'Carried advice acquired a new action')
    assert((await $('#fl-stamp').innerText()).includes('简报 · 至'),'Previous edition looks current')
    await carried.click()
    await $('.ob-result[open] fieldset button').nth(1).click()
    await tab.waitForFunction(()=>!document.querySelector('.ob-result[open] fieldset')?.hasAttribute('aria-busy'))
    await tab.keyboard.press('Escape')
    await $('#fl-past').waitFor()
    await tab.reload()
    await $('#fl-past').waitFor()
    assert(!await $('.fl-brief').isVisible(),'Completed action returned after reload')
    // A time-bounded health action does not reuse yesterday's nutrition notes or readings.
    carry.sections=[{cards:['wellbeing','meals']}]
    carry.notes={wellbeing:{title:'同一时间称重',body:'记录之后再看趋势。',source:'演示测量'},meals:{body:'过期的餐食建议',source:'已过期'}}
    carry.expires.wellbeing=carry.expires['item:0']
    const fresh={asOf:custom.date,weight:{date:previous,value:60.5,samples:1}}
    await tab.route('**/api/weight-context?*',r=>r.fulfill({json:fresh}))
    await $('#fl-refresh').click()
    await $('.fl-measure').waitFor()
    const nightText=await $('.fl-wellbeing').innerText()
    assert(nightText.includes('121 斤')&&nightText.includes('建议 · 至')&&!nightText.includes('今天测量'),'Overnight measurements lost their date')
    assert(!(await $('#fl-journal').innerText()).includes('过期的餐食建议'),'Previous dietary note carried over')
    carry.expires.wellbeing='2000-01-01T08:00+08:00'
    await $('#fl-refresh').click()
    await $('.fl-wellbeing').waitFor({state:'detached'})
    await tab.unroute('**/api/weight-context?*')
    await tab.unroute('**/portal/briefings')
    // Empty editions keep history available without a panel or a second feed.
    await tab.route('**/portal/briefings',r=>r.fulfill({json:[
      {date:'2000-01-01',generatedAt:'2000-01-01T00:00:00Z',items:[{title:'Archived',body:'Sample',source:'Demo'}]}
    ]}))
    await tab.reload()
    await $('#fl-past').waitFor()
    assert(!await $('.fl-brief').isVisible(),'Quiet day reserved a brief')
    await $('#fl-past').click()
    assert((await $('#fl-issues').innerText()).includes('Archived'),'History lost on quiet days')
    await tab.keyboard.press('Escape')
    assert(!await tab.locator('#fl-gear').count(),'An inactive inventory tile returned')
    const noData=async r=>r.fulfill({json:{meals:0,conflicts:0,diet:{day:custom.date,count:0,known:0,days:0,previousHigh:0}}})
    await tab.route('**/portal/health-summary?*',noData)
    await tab.route('**/portal/career-summary',r=>r.fulfill({json:{available:true,upcoming:[],recent:0,progressing:0,waiting:12}}))
    await tab.reload()
    await $('#fl-past').waitFor()
    await tab.waitForFunction(()=>!document.querySelector('#fl-refresh').hasAttribute('aria-busy'))
    assert(!await $('#fl-journal').isVisible()&&!await $('#fl-career').isVisible(),'Empty automatic cards should not occupy space')
    assert(await $('#fl-meal').isVisible(),'Quiet day lost the meal action')
    await tab.unroute('**/portal/health-summary?*')
    await tab.route('**/portal/health-summary?*',r=>r.fulfill({json:{meals:1,conflicts:0,
      diet:{day:custom.date,count:1,known:0,days:1,sodiumDays:0,previousHigh:0}}}))
    await tab.unroute('**/portal/career-summary')
    await $('#fl-refresh').click()
    const journal=$('#fl-journal')
    await journal.waitFor()
    assert((await journal.innerText()).includes('今日饮食'),'Diet summary missing')
    assert(!/次检查|台在用|台退役/.test(await $('.fl-grid').innerText()),'Passive statistics returned')
    await journal.click()
    await tab.waitForURL(/#health\/meals$/)
    await tab.emulateMedia({reducedMotion:'no-preference'})
    assert(!errors.length,'Script error in demo: '+errors.join(', '))
    return {routes:routes.length,widths:widths.length,errors:errors.length}
  }finally{
    await context.close()
  }
}
