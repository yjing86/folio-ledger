const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const vm = require('node:vm')

const source = readFileSync(resolve(__dirname, '../src/features/reports/settlement-state.js'), 'utf8')
const { annualTarget, annualDifference, investmentDisplay } = vm.runInNewContext(source + '\n;({annualTarget,annualDifference,investmentDisplay})')
const signedCents = row => Math.round(Number(row.金额) * 100) * (row.类型 === '支出' ? -1 : 1)

test('the displayed components add up even before annual settlement',()=>{
  for(const amount of [-1520,0,4210]){
    const pending=investmentDisplay(amount,{pending:true,recorded:true})
    assert.equal(pending.label,'投资暂计')
    assert.equal(7500-2400+pending.value,5100+amount)
    assert.equal(investmentDisplay(amount,{monthly:true,recorded:true}).value,amount)
    assert.equal(investmentDisplay(amount).label,'投资净收益')
  }
  assert.equal(investmentDisplay(0,{pending:true}).value,'待结算')
  assert.equal(investmentDisplay(0,{monthly:true}).value,'按年结算')
})

test('profits and losses are adjusted once per year, even when the ledger changes', () => {
  const target = annualTarget('2031', -12345)
  for (const booked of [43041, 0, -12345, -35000]) {
    const row = annualDifference(target, booked, '2031-11-23')
    assert.equal(signedCents(row) + booked, -12345)
    assert.equal(row.id, 'settlement-2031')
    assert.equal(row.日期, '2031')
    assert.equal(row.折算日期, '2031-11-23')
    assert.equal(row.币种, 'CNY')
  }
})

test('zero is a valid annual result and the FX reference ends with the year', () => {
  const zero = annualTarget('2026', 0)
  const row = annualDifference(zero, -2050, '2027-01-01')
  assert.equal(row.折算日期, '2026-12-31')
  assert.equal(row.金额, '20.50')
  assert.equal(row.分类, '投资收益')
  assert.equal(annualDifference(zero, 0, '2027-01-01').金额, '0.00')
})

test('historical periods and invalid targets cannot overwrite the annual report', () => {
  for (const year of ['2025', '2026-01', '0027']) assert.throws(() => annualTarget(year, 123))
  for (const value of [null, '0', 0.01, Infinity, NaN]) assert.throws(() => annualTarget('2026', value))
})
