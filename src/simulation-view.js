import { types } from './local-restore.js'

export function renderSimulationResult(result, formatMoney) {
  const { estimatedMonthsBefore, estimatedMonthsAfter, estimatedInterestSaved } = result
  document.getElementById('interestSaved').textContent = formatMoney(estimatedInterestSaved)
  const rows = [
    ['剩余本金',formatMoney(result.principalBeforePrepayment),formatMoney(result.principalAfterPrepayment)],
    ['剩余利息',formatMoney(result.estimatedInterestBefore),formatMoney(result.estimatedInterestAfter)],
    ['下期月供',formatMoney(result.parts.reduce((s,p)=>s+p.firstPaymentBefore.payment,0)),formatMoney(result.paymentAfter)],
    ['预计期限',estimatedMonthsBefore+' 期',estimatedMonthsAfter+' 期'],
  ]
  document.getElementById('comparisons').innerHTML = [['项目','还款前','还款后'],...rows].map(row =>
    '<div class="compare">' + row.map(item => '<span>'+item+'</span>').join('') + '</div>').join('')
  document.getElementById('parts').innerHTML = result.parts.filter(p=>p.appliedPrepayment).map(p=>
    '<p class="info">'+types[p.kind]+'偿还 '+formatMoney(p.appliedPrepayment)+' 元，预计缩短 '+p.estimatedMonthsSaved+' 期。</p>').join('')
}
