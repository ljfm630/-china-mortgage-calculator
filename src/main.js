import { fromCents, toCents } from './mortgage.js'
import { renderSimulationResult } from './simulation-view.js'
import { loadBook, saveBook, clearBook, restorePayload, readRestoreLink, types, methods } from './local-restore.js'
import { currentMonthValue, historyExtraPrincipal, overview, project, history, quote, record, undo } from './ledger.js'
import { icon } from './icons.js'

const $ = selector => document.querySelector(selector)
const money = value => value == null ? '—' : value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const yuan = value => money(value) + ' 元'
const percent = value => value.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:4}) + '%'
const clone = value => JSON.parse(JSON.stringify(value))
const routes = { home: ['首页','LayoutDashboard'], records:['还款记录','History'], prepay:['提前还款','Calculator'] }
const rowNames = { monthly:'月供还款', early:'提前还款', snapshot:'月度更新', legacy:'历史提前还款' }

let book, demo = false, loadError = false
let hidden = false, filter = 'all', pageSize = 12, route = 'home'
let amount = '100000', priority = 'auto', reducePayment = false
let timeout, pendingRestore
const show = n => hidden ? '••••••' : money(n)
const action = (id, label, symbol, cls = '', data = '') => `<button class="${cls}" type="button" data-action="${id}" ${data}>${symbol ? icon(symbol) : ''}${label}</button>`
const closeButton = '<button type="button" data-action="close" aria-label="关闭">' + icon('X') + '</button>'
const badge = kind => `<span class="badge ${kind}">${icon(kind === 'fund' ? 'Landmark' : 'Building2')}</span>`

// 全部为虚构的体验数据，不写入存储，真实账本优先。
function example() {
  const loans = {}
  for (const [kind, originalPrincipal, currentBalance, annualRate] of [['fund',600000,426300,2.6],['bank',900000,658200,3.45]]) {
    const loan = loans[kind] = {
      state:{currentBalance,minimumPayment:0},
      loanProfile:{originalPrincipal, annualRate, officialRemainingMonths:216, repaymentMethod:'等额本息', paidInterest:0},
      records:[], undoFrom:0,
    }
    const step = project(loan).firstPaymentBefore
    for (let i=3; i>=1; i--) {
      const now = new Date()
      const month = currentMonthValue(new Date(now.getFullYear(),now.getMonth()-i,1))
      const interest = fromCents(toCents(step.interest) + i * 400)
      const principal = fromCents(toCents(step.payment)-toCents(interest))
      loan.records.push({month,type:'monthly',principal,interest,fee:0,balance:fromCents(toCents(currentBalance)+toCents(step.principal)*(i-1)-200*i*(i-1)),previousMonths:216+i})
      loan.loanProfile.paidInterest += interest
    }
    loan.undoFrom = loan.records.length
  }
  return restorePayload({version:6,loans})
}

try { book = loadBook(localStorage) }
catch { loadError = true }
if (!book) { book = example(); demo = true }

$('#app').innerHTML = `
  <header class="page-header"><div class="container between">
    <a class="brand" href="#home"><img src="./icon.svg" alt="">还款规划</a>
    <nav>${Object.entries(routes).map(([id,[title,symbol]]) => `<a href="#${id}">${icon(symbol)}${title}</a>`).join('')}</nav>
    <div class="tools flex">${action('backup','备份恢复','DatabaseBackup')}${action('settings','贷款设置','Settings')}</div>
  </div></header>
  <main class="container"></main>
  <footer>${icon('ShieldCheck')} 账本仅保存在本机浏览器，请定期备份</footer>
  <dialog aria-labelledby="dialogTitle"></dialog><div role="status" id="toast" hidden></div>`
function toast(message) {
  clearTimeout(timeout)
  $('#toast').textContent = message
  $('#toast').hidden = false
  timeout = setTimeout(() => $('#toast').hidden = true, 2800)
}
function heading() {
  const title = route === 'home' ? '我的房贷' : routes[route][0]
  return `<div class="heading between"><div class="flex"><h1>${title}</h1>${demo?'<span class="pill">示例账本</span>':''}</div>
  <div class="flex">${demo ? action('settings','添加我的贷款',null,'outline') : ''}
  ${route !== 'prepay' && overview(book).balance ? action('record','记录还款','Plus','primary'):''}</div></div>
  ${loadError?'<p class="warning">原账本读取失败，已停止写入。当前展示示例，请先检查本机数据或恢复备份。</p>':''}`
}
function renderHome(summary) {
  const {items,balance,repaid,original,percent:progress,months,payment} = summary
  return `<div class="overview">
    <section class="card hero" aria-label="还贷进度">
      <div class="balance-label flex">剩余本金（元）<button type="button" data-action="hide" aria-label="${hidden?'显示':'隐藏'}金额">${icon(hidden?'EyeOff':'Eye')}</button></div>
      <strong id="principalRemaining" class="big">${show(balance)}</strong>
      <div class="repayment-progress">
        <div class="progress-head"><span>已还本金 <b id="principalProgressPercent">${progress}%</b></span><span>${!balance?'已结清':months?'剩余 '+months+' 期':'待补充期数'}</span></div>
        <div class="progress-track"><div id="principalProgressFill" class="progress-fill" style="width:${progress}%"></div></div>
        <div class="progress-stats">
          <div><span>贷款总额（元）</span><strong>${show(original)}</strong></div>
          <div><span>已还本金（元）</span><strong id="principalRepaid">${show(repaid)}</strong></div>
        </div>
      </div>
    </section>
    <section class="card loans">
      <div class="between"><h2>${icon('CalendarDays')}下期月供（元）</h2>${action('prepay','提前还款 '+icon('ChevronRight'),null,'link')}</div>
      <strong class="big">${payment == null?'请完善贷款设置':show(payment)}</strong>
      <div class="loan-list">${items.map(({kind,loan,due}) => `
        <button class="loan" data-action="settings" data-kind="${kind}">${badge(kind)}
          <span><b>${types[kind]}</b> <span class="rate ${kind}">${percent(loan.loanProfile.annualRate)}</span>
          <small>剩余本金 ${show(loan.state.currentBalance)} 元</small></span>
          <strong>${loan.state.currentBalance?'¥ '+show(due):'已结清'}</strong>
        </button>`).join('')}</div>
    </section></div>`
}
function renderHistory() {
  const home = route === 'home'
  const rows = history(book).map((row,id)=>({...row,id})).filter(r=>home || filter==='all' || r.kind===filter)
  const count = home ? 4 : pageSize
  const interest = home || filter==='all' ? overview(book).interest : book.loans[filter].loanProfile.paidInterest
  return `<section class="card history">
    <div class="between"><h2>${icon('History')}${home?'最近还款':'还款明细'}</h2>
    ${home ? action('records','查看全部 '+icon('ChevronRight'),null,'link') :
      '<span class="muted">已录利息合计 '+show(interest)+' 元</span>'}</div>
    ${!home && Object.keys(book.loans).length===2 ? segments('filter', [['all','全部'],['fund','公积金'],['bank','商贷']],filter) : ''}
    ${rows.length ? `
      <div class="tr th"><span>还款月份</span><span>贷款类型</span><span>还款类型</span><span>本金（元）</span><span>利息（元）</span><span>合计（元）</span><span></span></div>
      ${rows.slice(0,count).map(r => `<button class="tr entry" data-action="detail" data-id="${r.id}">
        <span>${r.month.replace('-',' 年 ')} 月</span>
        <span class="flex">${badge(r.kind)}${types[r.kind]}</span>
        <span><span class="type ${r.type}">${rowNames[r.type]}</span></span>
        <span>${show(r.principal)}</span><span>${show(r.interest)}</span>
        <strong>${r.type==='snapshot'?'查看余额':show(fromCents(toCents(r.principal)+toCents(r.interest)+toCents(r.fee)))}</strong>
        ${icon('ChevronRight')}</button>`).join('')}
      ${!home && rows.length>count ? action('more','加载更多','ChevronDown','link center'):''}` :
      '<div class="empty">暂无还款记录</div>'}
  </section>`
}
function segments(name, items, selected) {
  return `<div class="segments">${items.map(([value,label])=>`<button type="button" data-action="${name}" data-value="${value}" aria-pressed="${value===selected}">${label}</button>`).join('')}</div>`
}
function field(id,label,value='',unit='元',required=true) {
  return `<label class="money-field"><span>${label}</span><span class="money-input"><input id="${id}" name="${id}" type="text" inputmode="decimal" autocomplete="off" value="${typeof value === 'number'?value:''}" placeholder="请输入" ${required?'required':''}><b>${unit}</b></span></label>`
}
function renderPrepayment(summary) {
  if (!summary.balance) return '<div class="card empty">贷款已经结清</div>'
  const available = summary.items.filter(i=>i.loan.state.currentBalance)
  const flexible = available.some(i=>i.loan.loanProfile.repaymentMethod==='自由还款')
  if (flexible) reducePayment=false
  return `<div class="simulation">
    <section class="card">
      <h2>${icon('Calculator')}提前还款试算</h2>
      ${field('amount','提前还款金额')}
      <div class="quick flex">${[50000,100000,200000].filter(n=>n<summary.balance).concat(summary.balance).map(v => action('amount',v===summary.balance?'全部':v/10000+' 万',null,'','data-value="'+v+'"')).join('')}</div>
      ${available.length>1?'<p class="label">优先偿还</p>'+segments('priority',[['auto','高利率优先'],['fund','公积金'],['bank','商贷']],priority):''}
      ${flexible ? '<p class="info">自由还款按当前月供持续还款，预计期数可能与合同剩余期数不同。</p>':'<p class="label">还款方式</p>'+segments('mode',[['short','缩短期限'],['lower','减少月供']],reducePayment?'lower':'short')}
      <p class="info">按现在偿还本金、利率不变估算，不含违约金和日息。超出优先贷款余额的部分会分配到另一笔。请以银行结果为准。</p>
    </section>
    <section class="card"><h2>${icon('TrendingDown')}省息结果</h2>
      <div id="result" aria-live="polite">
        <div class="saving"><span>预计节省利息（元）</span><strong class="big" id="interestSaved"></strong></div>
        <div id="comparisons"></div><div id="parts"></div>
        ${action('apply','记录这笔提前还款','Plus','primary full')}
      </div><p id="calcError" role="alert" class="warning" hidden></p>
    </section></div>`
}
function readAmount() {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(amount)) throw Error('请输入有效金额，最多两位小数。')
  return quote(book, Number(amount),priority,reducePayment)
}
function simulate() {
  document.querySelectorAll('.quick button').forEach(b => b.setAttribute('aria-pressed',Number(b.dataset.value)===Number(amount)))
  try {
    const result = readAmount()
    renderSimulationResult(result, show)
    $('#calcError').hidden = true
    $('#result').hidden = false
  } catch (err) {
    $('#result').hidden = true
    $('#calcError').textContent = err.message
    $('#calcError').hidden = false
  }
}
function render() {
  const summary = overview(book)
  $('main').innerHTML = heading() + (route==='home'? renderHome(summary)+renderHistory():route==='records'?renderHistory():renderPrepayment(summary))
  document.querySelectorAll('nav a').forEach(a => a.setAttribute('aria-current',a.hash==='#'+route?'page':'false'))
  if ($('#amount')) { $('#amount').value=amount; simulate() }
}
function navigate() {
  route = Object.hasOwn(routes,location.hash.slice(1)) ? location.hash.slice(1) : 'home'
  filter='all'; pageSize=12
  render()
  window.scrollTo(0,0)
}
const dialog = $('dialog')
function modal(title, content, submitText, handler) {
  dialog.innerHTML = `<form><div class="between"><h2 id="dialogTitle">${title}</h2>${closeButton}</div>
    <div class="content">${content}</div><div class="dialog-end">
    <p class="warning" id="formError" role="alert" hidden></p>
    ${submitText?'<button class="primary full" type="submit">'+submitText+'</button>':''}</div></form>`
  $('form').onsubmit = event => {
    event.preventDefault()
    try { handler?.() }
    catch(error) { formError(error.message) }
  }
  if (!dialog.open) dialog.showModal()
  $('.content').scrollTop=0
}
function formError(message) {
  $('#formError').hidden = false
  $('#formError').textContent = message
}
function commit(next, message, real=false) {
  if (real || !demo) {
    if (loadError && !real) throw Error('原数据未能读取，请先恢复账本。')
    book = saveBook(localStorage,next)
    demo=false;loadError=false
  } else book = next
  amount = String(Math.min(100000, overview(book).balance))
  priority='auto';reducePayment=false
  dialog.close()
  if (location.hash !== '#home') location.hash = 'home'
  else navigate()
  toast(demo?'示例操作，仅本次体验有效':message)
}
function numeric(id, label, places = 2) {
  const raw = $('#'+id).value.trim()
  if (!/^\d{1,10}(\.\d{1,4})?$/.test(raw) || (raw.split('.')[1]?.length || 0) > places) throw Error('请核对'+label+'的数值和小数位数。')
  return Number(raw)
}
function settings(preferred) {
  const current = demo ? {} : book.loans
  const existing = Object.keys(current)
  const kind = preferred || existing[0] || 'fund'
  const forms = Object.keys(types).map(id=>{
    const {state={}, loanProfile:p={}} = current[id] || {}
    const method = p.repaymentMethod || '等额本息'
    return `<fieldset id="${id}Settings">
      <legend class="flex">${badge(id)}${types[id]}</legend>
      <div class="pair">${field(id+'Original','原贷款本金',p.originalPrincipal)}${field(id+'Balance','当前剩余本金',state.currentBalance)}
      ${field(id+'Rate','当前年利率',p.annualRate,'%')}${field(id+'Months','剩余期数',p.officialRemainingMonths,'期')}</div>
      <label class="money-field"><span>还款方式</span><select id="${id}Method">${methods.map(m=>`<option ${m===method?'selected':''}>${m}</option>`).join('')}</select></label>
      ${field(id+'Payment','当前最低还款额',state.minimumPayment || '')}
      <details><summary>累计已付利息（选填）</summary>${field(id+'Interest','已付利息合计',p.paidInterest??0,'元',false)}</details>
    </fieldset>`
  }).join('')
  const selected = existing.length===2?'both':kind
  const modes = [['fund','公积金'],['bank','商业贷款'],['both','组合贷款']].filter(([v])=>v==='both'||!existing.length||existing.includes(v))
  modal(demo?'添加我的贷款':'贷款设置',`
    ${demo?'<p class="info">填写自己的贷款数据，示例记录不会带入。</p>':''}
    ${modes.length>1 ? '<div id="loanType">'+segments('kind',modes,selected)+'</div>':''}
    ${forms}<p class="info">按最新账单填写。修改贷款参数后，之前的还款记录仍保留，但不再支持撤销。</p>`,
    '保存贷款',()=>{
      if(loadError) throw Error('请先备份原数据或使用备份恢复功能。')
      const next = demo ? {version:6,loans:{}} : clone(book)
      for (const id of Object.keys(types)) {
        if ($('#'+id+'Settings').disabled) continue
        const old = current[id]
        const repaymentMethod = $('#'+id+'Method').value
        const currentBalance = numeric(id+'Balance','剩余本金')
        const originalPrincipal = numeric(id+'Original','原贷款本金')
        const officialRemainingMonths = numeric(id+'Months','剩余期数',0)
        const annualRate = numeric(id+'Rate','年利率',4)
        const paidInterest = $('#'+id+'Interest').value.trim()?numeric(id+'Interest','已付利息'):0
        if (!originalPrincipal || currentBalance>originalPrincipal) throw Error(types[id]+'原本金须大于 0 且不低于余额。')
        if (annualRate>100 || officialRemainingMonths>1200 || !!officialRemainingMonths!==!!currentBalance) throw Error('请核对年利率和剩余期数，余额结清时填 0 期。')
        const minimumPayment = repaymentMethod==='自由还款' && currentBalance?numeric(id+'Payment','最低还款额'):0
        const loan = {
          state: {...old?.state, currentBalance, minimumPayment},
          loanProfile:{...old?.loanProfile, originalPrincipal,annualRate,officialRemainingMonths,repaymentMethod,paidInterest},
          records: old?.records || [], undoFrom:old?.undoFrom||0,
        }
        project(loan)
        if (old && JSON.stringify(old)!==JSON.stringify(loan)) loan.undoFrom=loan.records.length
        next.loans[id]=loan
      }
      commit(next,'贷款已保存',true)
    })
  selectKind(selected)
  if(existing.length===2 && preferred) $('#'+preferred+'Settings').scrollIntoView({block:'nearest'})
}
function selectKind(kind) {
  document.querySelectorAll('[data-action="kind"]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.value===kind))
  for (const id of Object.keys(types)) {
    const form = $('#'+id+'Settings')
    form.disabled = form.hidden = kind!=='both' && kind!==id
    const update = () => {
      const input = $('#'+id+'Payment')
      input.disabled = input.closest('label').hidden = $('#'+id+'Method').value!=='自由还款'
    }
    $('#'+id+'Method').onchange = update
    update()
  }
}
function detail(id) {
  const r = history(book)[id]
  const facts = [['贷款类型',types[r.kind]],['月份',r.month],['偿还本金',r.principal],['支付利息',r.interest],
    ['额外还本',r.type==='legacy'?historyExtraPrincipal(r):undefined],['其他费用',r.fee||undefined],['还款后余额',r.balance]]
  modal(rowNames[r.type], `<dl class="facts">${facts.filter(([,v])=>v!=null).map(([k,v])=>
    `<div><dt>${k}</dt><dd>${typeof v==='number'?show(v)+' 元':v}</dd></div>`).join('')}</dl>
    ${['snapshot','legacy'].includes(r.type)?'<p class="info">这是旧版存档，不会再次抵扣当前余额。</p>':''}
    ${r.undo?action('undo','撤销本笔记录','Undo2','link center','data-kind="'+r.kind+'"'):''}`)
}
const demoNotice = () => demo ? '<p class="notice">正在体验示例账本，本次记录不会保存。</p>':''
function monthField() {
  return `<label class="money-field"><span>实际还款月份</span><input id="month" type="month" max="${currentMonthValue()}" value="${currentMonthValue()}" required></label>`
}
function monthly(selected) {
  const available = Object.keys(book.loans).filter(k=>book.loans[k].state.currentBalance)
  const kind = selected || available[0]
  const loan = book.loans[kind]
  let step
  try { step = project(loan).firstPaymentBefore } catch {}
  const previous = loan.loanProfile.officialRemainingMonths
  modal('记录还款',demoNotice()+`
    ${available.length>1 ? segments('monthlyKind',available.map(k=>[k,types[k]]),kind) : '<p class="label">'+types[kind]+'</p>'}
    ${monthField()}
    ${field('monthlyUpdateBalance','还款后剩余本金',step?.remaining)}
    <div class="pair">${field('monthlyUpdateInterest','本月实际利息',step?.interest)}
    ${field('remainingMonths','还款后剩余期数',step?.remaining===0?0:Math.max(0,previous-1),'期')}</div>
    <p class="info">当前本金 ${yuan(loan.state.currentBalance)}。预填值为估算，请按实际账单核对。组合贷请分两笔记录。</p>
    ${action('prepay','想记提前还款？先试算','Calculator','link center')}`, '保存还款',()=>{
      const next=clone(book)
      record(next,kind,{type:'monthly',month:$('#month').value,balance:numeric('monthlyUpdateBalance','剩余本金'),
        interest:numeric('monthlyUpdateInterest','实际利息'),months:numeric('remainingMonths','期数',0)})
      commit(next,'已记录'+types[kind]+'月供')
    })
  $('#monthlyUpdateBalance').oninput=e=>{ if(e.target.value==='0') $('#remainingMonths').value=0 }
}
function apply() {
  const result = readAmount()
  const parts = result.parts.filter(r=>r.appliedPrepayment)
  modal('记录提前还款',demoNotice()+monthField()+parts.map(r=>{
    const loan=book.loans[r.kind]
    const left=loan.loanProfile.repaymentMethod==='自由还款' && r.principalAfterPrepayment ? loan.loanProfile.officialRemainingMonths : r.estimatedMonthsAfter
    return `<fieldset><legend>${types[r.kind]} · 还本 ${yuan(r.appliedPrepayment)}</legend>
      <div class="pair">${field(r.kind+'Left','实际剩余期数',left,'期')}${field(r.kind+'Fee','其他费用',0)}</div></fieldset>`
  }).join('')+'<p class="info">请按银行确认的剩余期数核对。仅记录已完成的还款，不会发起扣款。</p>', '确认记录',()=>{
    const next=clone(book)
    for(const r of parts) record(next,r.kind,{type:'early',month:$('#month').value,balance:r.principalAfterPrepayment,
      months:numeric(r.kind+'Left','期数',0),fee:numeric(r.kind+'Fee','费用')})
    commit(next,'提前还款已记录')
  })
}
function exportData() {
  const payload = { ...book, exportedAt: new Date().toISOString() }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = '个人还款规划-备份.json'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
  toast('备份已导出，请妥善保管。')
}
function backup(text='') {
  modal('备份与恢复',`
    <p class="info">数据只保存在当前浏览器。更换设备、清理缓存前请先导出。备份含财务信息，请妥善保管。</p>
    ${!demo?action('export','导出 JSON 备份','Download','outline full'):''}
    <label class="money-field"><span>选择备份文件</span><input id="importDataFile" type="file" accept=".json,application/json"></label>
    <label class="money-field"><span>或粘贴旧版恢复数据</span><textarea id="restore-text" placeholder="在这里粘贴备份内容"></textarea></label>
    ${!demo?action('clear','清除本机账本','Trash2','link center danger'):''}
    `, '检查备份',()=>{
      try {pendingRestore = restorePayload(JSON.parse($('#restore-text').value))}
      catch {throw Error('无法识别备份，请选择完整的还款规划器 JSON 文件。')}
      const summary = overview(pendingRestore)
      modal('确认恢复',`<p>备份中有 ${summary.items.length} 笔贷款、${history(pendingRestore).length} 条记录，剩余本金 ${yuan(summary.balance)}。</p>
        <p class="info">确认后会替换本机当前账本。${demo?'':'建议先导出原账本。'}</p>`,'确认恢复账本',()=>commit(pendingRestore,'已恢复备份',true))
    })
  $('#restore-text').value = text
  $('#importDataFile').onchange = async e=>{
    try { const file=e.target.files[0]; if(file) $('#restore-text').value = await file.text() }
    catch { formError('读取失败，请尝试粘贴备份内容。') }
  }
}
document.addEventListener('input', e=>{
  if(e.target.id==='amount'){ amount=e.target.value.trim();simulate() }
})
document.addEventListener('click', e=>{
  const button=e.target.closest('button[data-action]')
  if (!button) return
  const {action:id,value,kind}=button.dataset
  switch(id) {
    case 'close':dialog.close();break
    case 'hide':hidden=!hidden;render();break
    case 'settings':settings(kind);break
    case 'kind':selectKind(value);break
    case 'backup':backup();break
    case 'export':exportData();break
    case 'clear':modal('清除本机账本','<p>将永久删除此浏览器中的还款账本，包括旧版存档和未来计划。请先导出备份，清除后无法撤销。</p>','确认清除',()=>{
      clearBook(localStorage)
      location.replace(location.pathname + location.search + '#home')
      location.reload()
    });break
    case 'record':monthly();break
    case 'monthlyKind':monthly(value);break
    case 'filter':filter=value;pageSize=12;render();break
    case 'more':pageSize+=24;render();break
    case 'detail':detail(Number(button.dataset.id));break
    case 'amount':amount=$('#amount').value=value;simulate();break
    case 'priority':priority=value;render();break
    case 'mode':reducePayment=value==='lower';render();break
    case 'apply':apply();break
    case 'records':case 'prepay':dialog.close();location.hash=id;break
    case 'undo':modal('撤销记录','<p>将撤销这笔贷款的最近一条记录，恢复本金、期数和已付利息。</p>','确认撤销',()=>{
      const next=clone(book);undo(next.loans[kind]);commit(next,'已撤销还款')
    });break
  }
})
dialog.addEventListener('click', e=>{if(e.target===dialog) dialog.close()})
window.addEventListener('hashchange',navigate)
amount = String(Math.min(100000,overview(book).balance))
navigate()
if(location.hash.startsWith('#restore=')) {
  const hash = location.hash
  window.history.replaceState(null,'',location.pathname+location.search)
  try { backup(readRestoreLink(hash)) } catch { backup();formError('无法识别恢复链接，请粘贴完整的备份数据。') }
}
