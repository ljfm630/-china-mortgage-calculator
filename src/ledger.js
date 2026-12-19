import { simulatePrepayment, fromCents, toCents } from './mortgage.js'
import { types } from './local-restore.js'

export function currentMonthValue(date = new Date()) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0')
}
export function historyExtraPrincipal(entry) {
  const normalPrincipal = Math.max(0, toCents(entry.normalPayment) - toCents(entry.interest))
  return fromCents(Math.max(0, toCents(entry.principal) - normalPrincipal))
}

export function project({state, loanProfile}, amount = 0, reducePayment = false) {
  if (!state.currentBalance) return null
  if (!loanProfile.officialRemainingMonths) throw Error('请在贷款设置补充剩余期数。')
  if (toCents(amount) > toCents(state.currentBalance)) throw Error('提前还款不能超过剩余本金。')
  const result = simulatePrepayment({
    currentPrincipal: state.currentBalance, currentMinimumPayment: state.minimumPayment,
    annualRate: loanProfile.annualRate, officialRemainingMonths: loanProfile.officialRemainingMonths,
    repaymentMethod: loanProfile.repaymentMethod, prepaymentAmount: amount, reducePayment,
  })
  if (!result.payable) throw Error('月供不足以偿清贷款，请核对余额、利率和月供。')
  return result
}
export function overview(book) {
  let original = 0, balance = 0, interest = 0, payment = 0, months = 0, incomplete = false
  const items = Object.entries(book.loans).map(([kind, loan]) => {
    original += toCents(loan.loanProfile.originalPrincipal)
    balance += toCents(loan.state.currentBalance)
    interest += toCents(loan.loanProfile.paidInterest)
    months = Math.max(months, loan.loanProfile.officialRemainingMonths)
    let due = null
    try {
      due = project(loan)?.firstPaymentBefore?.payment ?? 0
      payment += toCents(due)
    } catch { incomplete = true }
    return {kind, loan, due}
  })
  const repaid = Math.max(0, original - balance)
  return {
    items, months, original: fromCents(original), balance: fromCents(balance), repaid: fromCents(repaid),
    percent: !original ? 0 : balance ? Math.min(99.9, Math.round(1000 * repaid / original) / 10) : 100,
    payment: incomplete ? null : fromCents(payment), interest: fromCents(interest),
  }
}
export function quote(book, amount, priority, reducePayment = false) {
  if (toCents(amount) <= 0) throw Error('请输入大于 0 的提前还款金额。')
  const loans = Object.entries(book.loans).filter(([,loan]) => loan.state.currentBalance)
  loans.sort(([a, left],[b, right]) => priority === 'auto'
    ? right.loanProfile.annualRate - left.loanProfile.annualRate
    : Number(b === priority) - Number(a === priority))
  let left = toCents(amount)
  if (left > loans.reduce((s,[,l]) => s + toCents(l.state.currentBalance),0)) throw Error('提前还款不能超过剩余本金。')
  const parts = loans.map(([kind,loan]) => {
    const paid = Math.min(left, toCents(loan.state.currentBalance))
    left -= paid
    const result = project(loan, fromCents(paid), reducePayment)
    return {kind, ...result}
  })
  const sum = f => fromCents(parts.reduce((s,p) => s + toCents(f(p)), 0))
  const before = Math.max(...parts.map(p => p.estimatedMonthsBefore))
  const after = Math.max(...parts.map(p => p.estimatedMonthsAfter))
  return {
    parts, appliedPrepayment: amount,
    principalBeforePrepayment: sum(p => p.principalBeforePrepayment),
    principalAfterPrepayment: sum(p => p.principalAfterPrepayment),
    estimatedInterestBefore: sum(p => p.estimatedInterestBefore),
    estimatedInterestAfter: sum(p => p.estimatedInterestAfter),
    estimatedInterestSaved: sum(p => p.estimatedInterestSaved),
    paymentAfter: sum(p => p.firstPaymentAfter?.payment || 0),
    estimatedMonthsBefore: before, estimatedMonthsAfter: after, estimatedMonthsSaved: before - after,
  }
}
export function history(book) {
  const rows = [
    ...book.monthlyUpdates.map(r => ({...r, kind:'fund', type:'snapshot'})),
    ...book.historicalPrepayments.map(r => ({...r, kind:'fund', type:'legacy'})),
  ]
  for (const [kind, loan] of Object.entries(book.loans)) {
    loan.records.forEach((r,i) => rows.push({...r, kind, undo: i === loan.records.length - 1 && i >= loan.undoFrom}))
  }
  return rows.reverse().sort((a,b) => b.month.localeCompare(a.month))
}
export function record(book, kind, {type, month, balance, interest = 0, fee = 0, months}) {
  const loan = book.loans[kind]
  const {state, loanProfile, records} = loan
  const latest = history(book).find(r => r.kind === kind)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > currentMonthValue() || (latest && latest.month > month)) {
    throw Error('请按实际还款顺序记录，月份不能晚于本月。')
  }
  if (type === 'monthly' && history(book).some(r => r.kind === kind && ['monthly','snapshot'].includes(r.type) && r.month === month)) {
    throw Error(types[kind] + '当月已记录月供，请勿重复记账。')
  }
  const principal = toCents(state.currentBalance) - toCents(balance)
  if (![interest,balance,fee].every(n => Number.isFinite(n) && n >= 0) || principal <= 0) throw Error('还款后余额要低于当前本金，金额不能为负。')
  const previousMonths = loanProfile.officialRemainingMonths
  if (!Number.isInteger(months) || months < 0 || months > 1200 || (balance > 0) !== (months > 0)) throw Error('请核对还款后剩余期数，结清时填 0。')
  records.push({type, month, balance, interest, fee, principal:fromCents(principal), previousMonths})
  state.currentBalance = balance
  loanProfile.paidInterest = fromCents(toCents(loanProfile.paidInterest) + toCents(interest))
  loanProfile.officialRemainingMonths = months
}
export function undo(loan) {
  if (loan.records.length <= loan.undoFrom) throw Error('贷款参数已调整，无法直接撤销。')
  const r = loan.records.pop()
  loan.state.currentBalance = fromCents(toCents(loan.state.currentBalance) + toCents(r.principal))
  loan.loanProfile.paidInterest = fromCents(Math.max(0, toCents(loan.loanProfile.paidInterest) - toCents(r.interest)))
  loan.loanProfile.officialRemainingMonths = r.previousMonths
}
