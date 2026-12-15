// Optional Playwright CLI scenario. Run from a loopback demo tab only.
async page=>{
  const base=new URL(page.url())
  const assert=(ok,label)=>{if(!ok)throw Error(label)}
  assert(base.protocol==='http:'&&base.hostname==='127.0.0.1'&&base.pathname==='/'&&
    await page.locator('#demoFlag').isVisible(),'Open the demo server before running the smoke test')
  const context=await page.context().browser().newContext({
    viewport:{width:390,height:844},colorScheme:'light',reducedMotion:'reduce'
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
    // Empty editions keep history available without a panel or a second feed.
    await tab.route('**/portal/briefings',r=>r.fulfill({json:[
      {date:'2000-01-01',generatedAt:'2000-01-01T00:00:00Z',items:[{title:'Archived',body:'Sample',source:'Demo'}]}
    ]}))
    await tab.goto(base.origin+'/#today')
    await $('#fl-refresh').click()
    await $('#fl-past').waitFor()
    assert(!await $('.fl-brief').isVisible(),'Quiet day reserved a brief')
    await $('#fl-past').click()
    assert((await $('#fl-issues').innerText()).includes('Archived'),'History lost on quiet days')
    await tab.keyboard.press('Escape')
    assert(!await tab.locator('#fl-gear').count(),'An inactive inventory tile returned')
    const journal=$('#fl-journal')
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
