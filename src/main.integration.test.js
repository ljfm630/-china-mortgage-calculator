import {test} from 'node:test'
import assert from 'node:assert/strict'
import {loadBook, restorePayload, saveBook, BOOK_KEY} from './local-restore.js'
import {overview, quote, record, undo, currentMonthValue, project, history} from './ledger.js'

function legacyStorage() {
  const stored = new Map()
  stored.set('gjj-prepayment-planner-v3',JSON.stringify({currentBalance:800000,minimumPayment:3500,savings:80000,totalMonthlyPayment:20000}))
  stored.set('gjj-loan-profile-v1',JSON.stringify({originalPrincipal:900000,annualRate:2.6,officialRemainingMonths:240,loanDate:'2024-01-01',repaymentMethod:'自由还款',originalTermMonths:360,paidInterest:7000}))
  stored.set('gjj-monthly-update-v1',JSON.stringify([{month:'2024-12',balance:800000,interest:1300}]))
  stored.set('gjj-historical-prepayment-v2',JSON.stringify([{month:'2024-12',actualPayment:20000,normalPayment:3500,interest:1300,principal:18700}]))
  stored.set('gjj-future-payment-plan-v1',JSON.stringify([{month:'2025-01',totalPayment:4500}]))
  return {getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v)}
}

test('原版五个存储键只读，保留个人参数且不重复抵扣旧记录',()=>{
  const storage = legacyStorage()
  const book = loadBook(storage)
  assert.equal(book.loans.fund.loanProfile.annualRate,2.6)
  assert.equal(book.loans.fund.loanProfile.officialRemainingMonths,240)
  assert.equal(book.loans.fund.state.minimumPayment,3500)
  assert.equal(overview(book).balance,800000)
  assert.equal(overview(book).interest,7000)
  assert.equal(history(book).length,2)
  assert.equal(storage.getItem(BOOK_KEY),null)
  const previous = storage.getItem('gjj-prepayment-planner-v3')
  const monthly = {month:currentMonthValue(),type:'monthly',balance:798000,interest:1500,months:239}
  record(book,'fund',monthly)
  saveBook(storage,book)
  const updated = loadBook(storage)
  assert.equal(overview(updated).interest,8500)
  assert.equal(overview(updated).balance,798000)
  assert.equal(updated.futurePlanEntries[0].totalPayment,4500)
  assert.equal(storage.getItem('gjj-prepayment-planner-v3'),previous)
  assert.throws(()=>record(updated,'fund',monthly),/重复/)
  undo(updated.loans.fund)
  assert.deepEqual(updated,loadBook(legacyStorage()))
})

function sampleLoan(balance,annualRate,method='等额本金') {
  return {state:{currentBalance:balance,minimumPayment:0},loanProfile:{annualRate,originalPrincipal:balance,officialRemainingMonths:12,repaymentMethod:method,paidInterest:0}}
}
function combo(){
  return restorePayload({version:6,loans:{fund:sampleLoan(120000,6),bank:sampleLoan(240000,12)}})
}
test('组合贷各自计算，提前还款按优先级分配，不会改变原始账本',()=>{
  const book=combo()
  assert.equal(overview(book).payment,33000)
  const r=quote(book,60000,'fund')
  assert.equal(r.estimatedInterestSaved,2850)
  assert.equal(r.estimatedMonthsSaved,0)
  assert.equal(r.parts[0].estimatedMonthsSaved,6)
  assert.equal(quote(book,60000,'fund',true).estimatedInterestSaved,1950)
  assert.equal(quote(book,60000,'auto').parts[0].kind,'bank')
  assert.equal(quote(book,250000,'bank').parts[1].appliedPrepayment,10000)
  assert.equal(quote(book,360000,'auto').estimatedMonthsAfter,0)
  assert.throws(()=>quote(book,360000.01,'auto'))
  assert.deepEqual(book,combo())
})
test('等额本息月供、利率为零、提前结清与末期尾差',()=>{
  const loan=sampleLoan(120000,6,'等额本息')
  assert.equal(project(loan).firstPaymentBefore.payment,10327.97)
  assert.equal(project(loan,60000,true).estimatedMonthsAfter,12)
  assert.equal(project(loan,120000).estimatedInterestAfter,0)
  loan.loanProfile.annualRate=0
  assert.equal(project(loan,36000).estimatedInterestSaved,0)
  assert.equal(project(loan,36000).estimatedMonthsSaved,3)
})
test('备份往返、低版本读取、错误导入拒绝覆盖',()=>{
  for(const version of [1,2,3,4,5]) {
    const old=restorePayload({version,state:{currentBalance:2400}})
    assert.equal(overview(old).balance,2400)
    assert.deepEqual(restorePayload(JSON.parse(JSON.stringify(old))),old)
  }
  const store=legacyStorage()
  const book=combo()
  saveBook(store,book)
  book.loans.fund.state.currentBalance=-1
  assert.throws(()=>saveBook(store,book))
  assert.deepEqual(loadBook(store),combo())
  assert.throws(()=>restorePayload({version:6,loans:{}}))
  assert.throws(()=>restorePayload({version:5,state:{currentBalance:'abc'}}))
})

test('提前记账后保存、恢复、再撤销可以精确返回原始本金',()=>{
  const book = combo()
  const store = legacyStorage()
  const r = quote(book, 260000.14, 'auto')
  for (const part of r.parts) record(book, part.kind, {
    month:currentMonthValue(),type:'early',balance:part.principalAfterPrepayment,
    months:part.estimatedMonthsAfter,fee:32.12,
  })
  saveBook(store,book)
  const restored = loadBook(store)
  assert.equal(overview(restored).balance,99999.86)
  for (const loan of Object.values(restored.loans)) undo(loan)
  assert.deepEqual(restored,combo())
})
