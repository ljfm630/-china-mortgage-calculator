import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { projectLoan, simulatePrepayment, toCents } from './mortgage.js'
import { calculateExtraPrepayment } from './payment-plan.js'
import { simulateFuturePlan } from './future-plan.js'

describe('还款规划核心', () => {
  it('按分取整', () => assert.equal(toCents(50000.009), 5_000_001))
  it('可根据输入的贷款参数完成提前还款测算', () => {
    const result = simulatePrepayment({
      currentPrincipal: 800_000,
      prepaymentAmount: 16_500,
      annualRate: 2.6,
      currentMinimumPayment: 3_500,
      officialRemainingMonths: 240,
    })
    assert.equal(result.principalAfterPrepayment, 783_500)
    assert.equal(result.payable, true)
    assert.equal(result.officialRemainingMonths, 240)
    // 每月 3500 元不足以在 240 期内偿清这笔贷款。按相同的月供比较。
    assert.equal(result.estimatedMonthsBefore, 316)
    assert.equal(result.estimatedMonthsAfter, 307)
    assert.equal(result.estimatedMonthsSaved, 9)
    assert.ok(result.estimatedInterestSaved > 0)
  })
  it('总还款额包含最低还款额', () => assert.equal(calculateExtraPrepayment(20_000, 3_500), 16_500))
  it('未来单月总还款会先支付利息，只有剩余部分减少本金', () => {
    const result = simulateFuturePlan({
      currentPrincipal: 1_012_206.88,
      annualRate: 2.6,
      currentMinimumPayment: 4_256.67,
      officialRemainingMonths: 337,
      startMonth: '2026-10',
      entries: [
        { month: '2026-10', totalPayment: 5_000 },
      ],
    })
    const step = result.steps[0]
    assert.equal(step.estimatedInterestPayment, 2_193.11)
    assert.equal(step.extraPrepayment, 743.33)
    assert.equal(step.principalReduction, 2_806.89)
    assert.equal(step.endingBalance, 1_009_399.99)
  })

  it('未来计划可连续叠加', () => {
    const result = simulateFuturePlan({
      currentPrincipal: 800_000,
      annualRate: 2.6,
      currentMinimumPayment: 3_500,
      officialRemainingMonths: 240,
      startMonth: '2026-10',
      entries: [
        { month: '2026-10', totalPayment: 20_000 },
        { month: '2026-11', totalPayment: 10_000 },
        { month: '2026-12', totalPayment: 8_000 },
      ],
    })
    assert.equal(result.steps.length, 3)
    assert.ok(result.steps[0].endingBalance > result.steps[1].endingBalance)
    assert.ok(result.steps[1].endingBalance > result.steps[2].endingBalance)
    assert.ok(result.steps.every((step) => step.estimatedInterestSaved >= 0))
    assert.ok(result.steps.every((step) => step.cumulativeInterestSaved >= step.estimatedInterestSaved))
    const summedMarginalSavings = result.steps.reduce((sum, step) => sum + step.estimatedInterestSaved, 0)
    assert.ok(Math.abs(summedMarginalSavings - result.estimatedInterestSaved) < 0.02)
    assert.ok(result.estimatedMonthsSaved > 0)
  })
  it('最低还款不足以覆盖利息时不可还清', () => {
    const result = projectLoan({ principal: 1_000_000, annualRate: 12, monthlyPayment: 5_000 })
    assert.equal(result.payable, false)
  })
})
