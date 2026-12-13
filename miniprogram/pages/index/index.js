const STORAGE_KEY = 'gjj-mini-history-v1'
const cents = v => Math.max(0, Math.round((Number(v) || 0) * 100))
const yuan = v => (v / 100).toFixed(2)
function annuityPayment(principalCents, annualRate, months) {
  const r = Number(annualRate) / 1200
  if (!r) return Math.ceil(principalCents / months)
  return Math.round(principalCents * r * Math.pow(1 + r, months) / (Math.pow(1 + r, months) - 1))
}
function project(principal, rate, payment) {
  let balance = principal, interestTotal = 0, count = 0
  const monthlyRate = Number(rate) / 1200
  while (balance > 0 && count < 1200) {
    const interest = Math.round(balance * monthlyRate)
    if (payment <= interest) return { payable: false, interest: interestTotal, months: null }
    const principalPaid = Math.min(balance, payment - interest)
    balance -= principalPaid
    interestTotal += interest
    count++
  }
  return { payable: balance === 0, interest: interestTotal, months: count }
}
Page({
  data: {
    principal: '', rate: '2.6', months: '240', payment: '', extra: '',
    result: null, history: [], historyTotal: '0.00', historyMonth: '',
    hTotal: '', hPrincipal: '', hInterest: '', hNormal: ''
  },
  onLoad() { this.loadHistory() },
  onInput(e) { this.setData({ [e.currentTarget.dataset.key]: e.detail.value, result: null }) },
  calculate() {
    const p = cents(this.data.principal), r = Number(this.data.rate), n = Number(this.data.months), x = cents(this.data.extra)
    if (!p || !Number.isFinite(r) || r < 0 || !Number.isInteger(n) || n < 1 || n > 1200) {
      wx.showToast({ title: '请检查本金、利率和期限', icon: 'none' }); return
    }
    const payment = this.data.payment.trim() ? cents(this.data.payment) : annuityPayment(p, r, n)
    if (!payment) { wx.showToast({ title: '月供金额无效', icon: 'none' }); return }
    const before = project(p, r, payment)
    const applied = Math.min(p, x)
    const after = project(p - applied, r, payment)
    if (!before.payable || !after.payable) {
      wx.showToast({ title: '当前月供不足以覆盖每月利息，请核对数据', icon: 'none' }); return
    }
    const saved = Math.max(0, before.interest - after.interest)
    this.setData({ result: {
      beforeInterest: yuan(before.interest), afterInterest: yuan(after.interest),
      saved: yuan(saved), afterMonths: after.months, afterPrincipal: yuan(p - applied),
      note: this.data.payment ? '按你填写的当前月供固定不变进行逐月估算。公积金自由还款的实际最低还款额可能动态变化，本结果不替代官方试算。' : '月供按等额本息公式估算；提前还款后假设月供保持不变。'
    }})
  },
  onHistoryMonth(e) { this.setData({ historyMonth: e.detail.value.slice(0, 7) }) },
  loadHistory() {
    const history = wx.getStorageSync(STORAGE_KEY) || []
    this.setData({ history, historyTotal: yuan(history.reduce((s, x) => s + cents(x.total), 0)) })
  },
  addHistory() {
    const { historyMonth, hTotal, hPrincipal, hInterest, hNormal } = this.data
    if (!historyMonth || !hTotal || !hPrincipal || !hInterest) {
      wx.showToast({ title: '请填写月份、总还款、本金和利息', icon: 'none' }); return
    }
    if (Math.abs(cents(hPrincipal) + cents(hInterest) - cents(hTotal)) > 1) {
      wx.showToast({ title: '本金与利息之和应等于总还款', icon: 'none' }); return
    }
    const history = [{ id: Date.now(), month: historyMonth, total: Number(hTotal), principal: Number(hPrincipal), interest: Number(hInterest), normal: Number(hNormal || 0) }, ...this.data.history]
    wx.setStorageSync(STORAGE_KEY, history)
    this.setData({ hTotal: '', hPrincipal: '', hInterest: '', hNormal: '' })
    this.loadHistory()
    wx.showToast({ title: '已保存', icon: 'success' })
  },
  deleteHistory(e) {
    const id = Number(e.currentTarget.dataset.id)
    const history = this.data.history.filter(x => x.id !== id)
    wx.setStorageSync(STORAGE_KEY, history)
    this.loadHistory()
  }
})