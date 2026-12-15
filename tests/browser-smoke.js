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
    await $('#ld-q').fill('')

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
    assert(!errors.length,'Script error in demo: '+errors.join(', '))
    return {routes:routes.length,widths:widths.length,errors:errors.length}
  }finally{
    await context.close()
  }
}
