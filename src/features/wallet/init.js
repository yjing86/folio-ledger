applyMode()
for (const button of document.querySelectorAll('#mode button')) {
  button.onclick = () => switchAppearance(button.dataset.mode,button)
}
document.querySelector('#feeStamp').textContent=config.cardDate?'费用条款核对于 '+config.cardDate:'演示数据'
document.getElementById('demoFlag').hidden=!config.demo
const filters = document.querySelectorAll('#wallet nav button')
const cards = document.querySelectorAll('#wallet article')
const dialog = document.querySelector('dialog[aria-label="卡片详情"]')
const details = document.querySelector('#details')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
