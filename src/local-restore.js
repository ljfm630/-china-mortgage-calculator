// 原版的五个键只读。首次编辑时才把完整账本写到新键，一次写入，避免部分恢复。
const STORAGE_KEYS = {
  state: 'gjj-prepayment-planner-v3',
  loanProfile: 'gjj-loan-profile-v1',
  futurePlanEntries: 'gjj-future-payment-plan-v1',
  historicalPrepayments: 'gjj-historical-prepayment-v2',
  monthlyUpdates: 'gjj-monthly-update-v1',
}
export const BOOK_KEY = 'gjj-repayment-book-v6'
export const types = { fund: '公积金贷款', bank: '商业贷款' }
export const methods = ['等额本息', '等额本金', '自由还款']
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const monthOK = m => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m)
function valid(ok) {
  if (!ok) throw new Error('账本格式或数据有误，请核对备份内容。')
}
function number(n, limit = 9999999999.99) {
  valid(['number','string'].includes(typeof n) && String(n).trim() !== '' && Number.isFinite(+n) && +n >= 0 && +n <= limit)
  return +n
}
function readRows(rows, fields) {
  valid(Array.isArray(rows))
  return rows.map(row => {
    valid(object(row) && monthOK(row.month))
    const entry = { month: row.month }
    for (const key of fields) entry[key] = number(row[key])
    return entry
  })
}
function readLoan(item, legacy) {
  valid(object(item) && object(item.state) && (legacy || object(item.loanProfile)))
  const state = { ...item.state }
  const loanProfile = { ...item.loanProfile }
  for (const key of ['currentBalance','minimumPayment']) state[key] = number(state[key] ?? (legacy ? 0 : undefined))
  for (const key of ['originalPrincipal','annualRate','officialRemainingMonths','paidInterest']) {
    loanProfile[key] = number(loanProfile[key] ?? (legacy ? 0 : undefined), key === 'annualRate' ? 100 : undefined)
  }
  valid(Number.isInteger(loanProfile.officialRemainingMonths) && loanProfile.officialRemainingMonths <= 1200)
  if (!legacy) valid(loanProfile.originalPrincipal >= state.currentBalance)
  else if (!loanProfile.originalPrincipal) loanProfile.originalPrincipal = state.currentBalance
  if (!methods.includes(loanProfile.repaymentMethod)) loanProfile.repaymentMethod = '自由还款'
  const records = (item.records ?? [])
  valid(Array.isArray(records))
  const entries = records.map(r => {
    valid(object(r) && monthOK(r.month) && ['monthly','early'].includes(r.type))
    const result = { month: r.month, type: r.type }
    for (const k of ['principal','interest','balance','previousMonths','fee']) result[k] = number(r[k])
    valid(Number.isInteger(result.previousMonths) && result.previousMonths <= 1200)
    return result
  })
  return { state, loanProfile, records: entries, undoFrom: number(item.undoFrom ?? 0) }
}
export function restorePayload(payload) {
  valid(object(payload))
  const legacy = payload.version !== 6
  const loans = {}
  if (legacy) {
    valid(payload.version == null || [1,2,3,4,5].includes(payload.version))
    valid((object(payload.state) && payload.state.currentBalance != null) || (object(payload.loanProfile) && payload.loanProfile.originalPrincipal != null))
    loans.fund = readLoan({ state: payload.state ?? {}, loanProfile: payload.loanProfile }, true)
  } else {
    valid(object(payload.loans))
    for (const kind of Object.keys(payload.loans)) {
      valid(Object.hasOwn(types, kind))
      loans[kind] = readLoan(payload.loans[kind], false)
    }
  }
  valid(Object.keys(loans).length)
  return {
    version: 6, loans,
    // 不再显示未来计划，仍随备份保留。月度快照与历史提前还款已反映在当前余额中。
    futurePlanEntries: readRows(payload.futurePlanEntries ?? [], ['totalPayment']),
    historicalPrepayments: readRows(payload.historicalPrepayments ?? [], ['actualPayment','principal','interest','normalPayment']),
    monthlyUpdates: readRows(payload.monthlyUpdates ?? [], ['balance','interest']),
  }
}
export function loadBook(storage) {
  const current = storage.getItem(BOOK_KEY)
  if (current !== null) return restorePayload(JSON.parse(current))
  const payload = {}
  for (const [field, key] of Object.entries(STORAGE_KEYS)) {
    const raw = storage.getItem(key)
    if (raw !== null) payload[field] = JSON.parse(raw)
  }
  return Object.keys(payload).length ? restorePayload(payload) : null
}
export function clearBook(storage) {
  for (const key of Object.values(STORAGE_KEYS)) storage.removeItem(key)
  storage.removeItem(BOOK_KEY)
}
export function saveBook(storage, book) {
  const validated = restorePayload(book)
  storage.setItem(BOOK_KEY, JSON.stringify(validated))
  return validated
}
export function readRestoreLink(hash) {
  const encoded = hash.slice('#restore='.length).replace(/-/g, '+').replace(/_/g, '/')
  return new TextDecoder().decode(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)))
}
