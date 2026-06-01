'use strict';

const STORAGE_KEY = 'controleFinanceiroPWA.v3';
const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbzb1XlFawL49EtVr0tUVzp2LFmUWAb9kzCcycNHs2ZdPLcEwHjH1GUmnVkQcmypZ40VkQ/exec';
const LEGACY_STORAGE_KEYS = ['controleFinanceiroPWA.v2', 'controleFinanceiroPWA.v1'];

const defaultState = () => ({
  config: { apiUrl: DEFAULT_API_URL },
  cartoes: [],
  faturas: [],
  contas: [],
  gastos: [],
  receitas: [],
  dividas: [],
  comprovantes: []
});

const ENTITIES = ['cartoes', 'faturas', 'contas', 'gastos', 'receitas', 'dividas', 'comprovantes'];
const ENTITY_TO_TAB = { cartoes: 'cartoes', faturas: 'faturas', contas: 'contas', gastos: 'gastos', receitas: 'receitas', dividas: 'dividas', comprovantes: 'comprovantes' };

let state = loadLocal();
if (!state.config.apiUrl || /COLE_AQUI|SEU_CODIGO|SUA_URL/i.test(String(state.config.apiUrl))) {
  state.config.apiUrl = DEFAULT_API_URL;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
}

let cameraStream = null;
let selectedReceiptFile = null;
let installPrompt = null;
let syncQueue = Promise.resolve();
let saveVersion = 0;

// GERENCIADOR DE MÊS SELECIONADO (Mantém no F5)
const today = () => new Date().toISOString().slice(0, 10);
const currentMonth = (date = new Date()) => {
  const d = typeof date === 'string' ? new Date(`${date.slice(0, 10)}T12:00:00`) : date;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

let activeMonth = localStorage.getItem('appSelectedMonth') || currentMonth();

function setActiveMonth(monthStr) {
  activeMonth = monthStr || currentMonth();
  localStorage.setItem('appSelectedMonth', activeMonth);
  const m1 = qs('#dashMonthFilter');
  const m2 = qs('#monthFilter');
  if (m1 && m1.value !== activeMonth) m1.value = activeMonth;
  if (m2 && m2.value !== activeMonth) m2.value = activeMonth;
}

const qs = (selector, root = document) => root.querySelector(selector);
const qsa = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const brl = value => Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const uid = () => `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;

const numberValue = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  let text = String(value ?? '0').replace(/[^\d,.-]/g, '').trim();
  if (!text) return 0;
  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    text = lastComma > lastDot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (lastComma >= 0) {
    text = text.replace(',', '.');
  } else if ((text.match(/\./g) || []).length > 1) {
    text = text.replace(/\./g, '');
  }
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : 0;
};
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));

function readStorage(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { return null; }
}

function normalizeState(raw) {
  const base = defaultState();
  const safe = raw && typeof raw === 'object' ? raw : {};
  const result = { ...base, ...safe, config: { ...base.config, ...(safe.config || {}) } };
  ENTITIES.forEach(entity => { result[entity] = Array.isArray(safe[entity]) ? safe[entity] : []; });
  return result;
}

function loadLocal() {
  const current = readStorage(STORAGE_KEY);
  if (current) return normalizeState(current);
  for (const legacyKey of LEGACY_STORAGE_KEYS) {
    const legacy = readStorage(legacyKey);
    if (legacy) {
      const migrated = normalizeState(legacy);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
      return migrated;
    }
  }
  return defaultState();
}

function saveLocal() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }

function toast(message, type = '') {
  const host = qs('#toast');
  if (!host) return;
  const box = document.createElement('div');
  box.className = `toast-msg ${type}`;
  box.textContent = message;
  host.appendChild(box);
  setTimeout(() => box.remove(), 4200);
}

function setSyncStatus(text, type = '') {
  const el = qs('#syncStatus');
  if (el) { el.textContent = text; el.className = `sync-pill ${type}`; }
}

async function api(action, payload = {}) {
  const url = String(state.config.apiUrl || '').trim();
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, payload }) });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch (_) { throw new Error('Resposta inválida do Apps Script.'); }
  if (!response.ok || !data.ok) throw new Error(data.error || `Erro HTTP ${response.status}`);
  return data.data;
}

function queueSync(message = 'Salvo') {
  saveLocal();
  renderAll();
  const version = ++saveVersion;
  const snapshot = JSON.parse(JSON.stringify(state));
  syncQueue = syncQueue.catch(() => null).then(async () => {
    setSyncStatus('Sincronizando...', '');
    try {
      await api('saveAll', snapshot);
      if (version === saveVersion) setSyncStatus('Sincronizado', 'ok');
      toast(`${message} e sincronizado.`, 'ok');
      return true;
    } catch (error) {
      setSyncStatus('Falha na sincronização', 'err');
      toast(`Salvo localmente, mas erro na nuvem: ${error.message}`, 'err');
      return false;
    }
  });
  return syncQueue;
}

async function loadFromServer() {
  try {
    setSyncStatus('Carregando...', '');
    const remote = await api('loadAll', {});
    const apiUrl = state.config.apiUrl;
    state = normalizeState({ ...remote, config: { ...(remote.config || {}), apiUrl } });
    saveLocal();
    renderAll();
    setSyncStatus('Sincronizado', 'ok');
  } catch (error) {
    setSyncStatus('Falha ao carregar', 'err');
  }
}

function formData(form) {
  const data = Object.fromEntries(new FormData(form).entries());
  ['valor', 'limite', 'fechamento', 'vencimento', 'valorTotal', 'valorPago', 'pagamentoMensal'].forEach(key => {
    if (key in data) data[key] = numberValue(data[key]);
  });
  return data;
}

function fillForm(form, data) {
  Object.entries(data).forEach(([key, value]) => { if (form.elements[key]) form.elements[key].value = value ?? ''; });
  form.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function upsert(entity, data) {
  const now = new Date().toISOString();
  const clean = { ...data, updatedAt: now };
  if (clean.id) {
    const index = state[entity].findIndex(item => item.id === clean.id);
    if (index >= 0) { state[entity][index] = { ...state[entity][index], ...clean }; return state[entity][index]; }
  }
  const created = { ...clean, id: uid(), createdAt: now };
  state[entity].push(created);
  return created;
}

function removeItem(entity, id) { state[entity] = state[entity].filter(item => item.id !== id); }
function findCard(id) { return state.cartoes.find(card => card.id === id); }
function cardName(id) { const card = findCard(id); return card ? `${card.nome}${card.banco ? ` - ${card.banco}` : ''}` : 'Cartão'; }

function monthLabel(month) {
  if (!month || !/^\d{4}-\d{2}$/.test(month)) return '-';
  const [year, monthNumber] = month.split('-').map(Number);
  const capitalizedMonth = new Date(year, monthNumber - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return capitalizedMonth.charAt(0).toUpperCase() + capitalizedMonth.slice(1);
}

function sameMonth(date, month) { return Boolean(date && String(date).slice(0, 7) === month); }
function recurringFrom(date, month) { return Boolean(date && String(date).slice(0, 7) <= month); }

function statusTag(status) {
  const value = String(status || '-').toLowerCase();
  const className = value.includes('paga') || value.includes('quitada') ? 'ok' : value.includes('cancel') ? 'bad' : 'warn';
  return `<span class="tag ${className}">${escapeHtml(status || '-')}</span>`;
}

// LÓGICA ATUALIZADA: CÁLCULO DE AMORTIZAÇÃO DE DÍVIDA NO MÊS
function getDebtStateInMonth(debt, targetMonth) {
  let startStr = debt.dataInicial;
  if (!startStr) startStr = debt.createdAt ? debt.createdAt.slice(0, 10) : today();
  const startMonth = startStr.slice(0, 7);
  
  const remainingAtStart = Math.max(0, numberValue(debt.valorTotal) - numberValue(debt.valorPago));
  const monthly = numberValue(debt.pagamentoMensal);

  // Se o mês selecionado for ANTES do início da dívida, ou ela já foi paga, ou for marcada como quitada
  if (targetMonth < startMonth || remainingAtStart === 0 || String(debt.status).toLowerCase() === 'quitada') {
    return { remainingBefore: targetMonth < startMonth ? remainingAtStart : 0, paymentInMonth: 0, day: 5 }; 
  }

  // Calcula quantos meses inteiros se passaram desde o dataInicial até o mês em análise
  const [sY, sM] = startMonth.split('-').map(Number);
  const [tY, tM] = targetMonth.split('-').map(Number);
  const monthsElapsed = (tY - sY) * 12 + (tM - sM);

  if (monthsElapsed < 0) { // Ainda não começou
     return { remainingBefore: remainingAtStart, paymentInMonth: 0, day: parseInt(startStr.split('-')[2] || 5, 10) };
  }

  // Abate pagamentos dos meses anteriores
  const totalPaidBefore = monthsElapsed * monthly;
  const remainingBefore = Math.max(0, remainingAtStart - totalPaidBefore);

  // O pagamento no mês atual não pode exceder o que sobrou
  const paymentInMonth = monthly > 0 ? Math.min(remainingBefore, monthly) : 0;
  const day = parseInt(startStr.split('-')[2] || 5, 10);

  return { remainingBefore, paymentInMonth, day };
}

function monthTotals(month) {
  const receitas = state.receitas
    .filter(item => item.tipo === 'recorrente' ? recurringFrom(item.data, month) : sameMonth(item.data, month))
    .reduce((sum, item) => sum + numberValue(item.valor), 0);

  const faturas = state.faturas
    .filter(item => item.mes === month && String(item.status).toLowerCase() !== 'cancelada')
    .reduce((sum, item) => sum + numberValue(item.valor), 0);

  const contas = state.contas
    .filter(item => String(item.status).toLowerCase() !== 'cancelada')
    .filter(item => item.tipo === 'fixa' ? recurringFrom(item.data, month) : sameMonth(item.data, month))
    .reduce((sum, item) => sum + numberValue(item.valor), 0);

  const gastos = state.gastos
    .filter(item => sameMonth(item.data, month))
    .reduce((sum, item) => sum + numberValue(item.valor), 0);

  let dividas = 0;
  let dividaEmAberto = 0;

  state.dividas.forEach(item => {
    const { remainingBefore, paymentInMonth } = getDebtStateInMonth(item, month);
    dividas += paymentInMonth;
    dividaEmAberto += remainingBefore;
  });

  const saidas = faturas + contas + gastos + dividas;
  return { receitas, faturas, contas, gastos, dividas, saidas, saldo: receitas - saidas, dividaEmAberto };
}

function nextMonths(count = 12) {
  const base = new Date();
  base.setDate(1);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(base.getFullYear(), base.getMonth() + i, 1);
    return currentMonth(d);
  });
}

function projectionRows(count = 12) {
  let accumulated = 0;
  return nextMonths(count).map(month => {
    const totals = monthTotals(month);
    accumulated += totals.saldo;
    return { month, ...totals, acumulado: accumulated };
  });
}

function getPeriodFlow(month) {
  const periods = {
    p1: { label: 'Dia 01 ao 19', entradas: 0, saidas: 0 },
    p2: { label: 'Dia 20 ao fim do mês', entradas: 0, saidas: 0 }
  };

  const getDay = (dateStr) => {
    if (!dateStr) return 1;
    const parts = dateStr.split('-');
    return parts.length >= 3 ? parseInt(parts[2], 10) : 1;
  };

  const addFlow = (day, amount, type) => {
    const d = day > 31 ? 31 : (day < 1 ? 1 : day);
    let p = d <= 19 ? periods.p1 : periods.p2;
    p[type] += amount;
  };

  state.receitas.forEach(item => {
    if (item.tipo === 'recorrente' ? recurringFrom(item.data, month) : sameMonth(item.data, month)) {
      addFlow(getDay(item.data), numberValue(item.valor), 'entradas');
    }
  });

  state.contas.filter(item => String(item.status).toLowerCase() !== 'cancelada').forEach(item => {
    if (item.tipo === 'fixa' ? recurringFrom(item.data, month) : sameMonth(item.data, month)) {
      addFlow(getDay(item.data), numberValue(item.valor), 'saidas');
    }
  });

  state.gastos.filter(item => sameMonth(item.data, month)).forEach(item => {
     addFlow(getDay(item.data), numberValue(item.valor), 'saidas');
  });

  state.faturas.filter(item => item.mes === month && String(item.status).toLowerCase() !== 'cancelada').forEach(item => {
     const card = findCard(item.cartaoId);
     const day = card && card.vencimento ? parseInt(card.vencimento, 10) : 10;
     addFlow(day, numberValue(item.valor), 'saidas');
  });

  state.dividas.forEach(item => {
     const { paymentInMonth, day } = getDebtStateInMonth(item, month);
     if (paymentInMonth > 0) {
        addFlow(day, paymentInMonth, 'saidas');
     }
  });

  periods.p1.saldo = periods.p1.entradas - periods.p1.saidas;
  periods.p2.saldo = periods.p2.entradas - periods.p2.saidas;
  periods.p1.acumulado = periods.p1.saldo;
  periods.p2.acumulado = periods.p1.acumulado + periods.p2.saldo;

  return [periods.p1, periods.p2];
}

function renderDashboard() {
  const totals = monthTotals(activeMonth);
  const dashMonthLabel = qs('#dashMonthLabel');
  if (dashMonthLabel) dashMonthLabel.textContent = monthLabel(activeMonth);

  const openDebt = totals.dividaEmAberto;
  const rows = projectionRows(12);
  const best = rows.reduce((w, item) => item.saldo > w.saldo ? item : w, rows[0] || { month: activeMonth, saldo: 0 });

  const cards = [
    ['Faturas do mês', totals.faturas],
    ['Contas básicas', totals.contas],
    ['Gastos avulsos', totals.gastos],
    ['Dívidas abertas', openDebt],
    ['Saída total (Gastos)', totals.saidas],
    ['Sobra prevista', totals.saldo],
    ['Entradas totais (Receitas)', totals.receitas],
    ['Melhor mês adiante', `${monthLabel(best.month)} • ${brl(best.saldo)}`]
  ];

  qs('#dashboardCards').innerHTML = cards.map(([label, value]) => `
    <article class="card metric ${typeof value === 'number' && value >= 0 ? 'positive' : 'negative'}">
      <span>${escapeHtml(label)}</span>
      <strong>${typeof value === 'number' ? brl(value) : escapeHtml(value)}</strong>
    </article>`).join('');

  const periods = getPeriodFlow(activeMonth);
  const periodsHtml = periods.map(p => `
    <article style="background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 12px;">
      <h4 style="margin: 0 0 12px; color: var(--ink); border-bottom: 1px solid var(--line); padding-bottom: 6px;">${escapeHtml(p.label)}</h4>
      <div style="display:flex; justify-content: space-between; font-size: 0.9rem; margin-bottom: 8px;">
        <span style="color: var(--ok);">Entradas (Receitas):</span> <strong>${brl(p.entradas)}</strong>
      </div>
      <div style="display:flex; justify-content: space-between; font-size: 0.9rem; margin-bottom: 12px;">
        <span style="color: var(--bad);">Saídas (Gastos/Contas):</span> <strong>${brl(p.saidas)}</strong>
      </div>
      <div style="display:flex; justify-content: space-between; font-size: 1rem; border-top: 1px dashed var(--line); padding-top: 10px;">
        <span>Resultado do ciclo:</span> <strong style="color: ${p.saldo >= 0 ? 'var(--ok)' : 'var(--bad)'}">${brl(p.saldo)}</strong>
      </div>
    </article>
  `).join('');

  const dashboardPeriods = qs('#dashboardPeriods');
  if (dashboardPeriods) dashboardPeriods.innerHTML = periodsHtml;

  const monthInvoices = state.faturas.filter(item => item.mes === activeMonth && String(item.status).toLowerCase() !== 'cancelada');
  qs('#dashboardFaturas').innerHTML = monthInvoices.length
    ? monthInvoices.map(item => `<div class="mini-item"><b>${escapeHtml(cardName(item.cartaoId))}</b><span>${brl(item.valor)}</span></div>`).join('')
    : '<div class="empty">Nenhuma fatura lançada neste mês.</div>';

  let monthToPay = '-';
  let extraAvailable = 0;
  for (const item of rows) {
    if (item.saldo > 0) extraAvailable += item.saldo;
    if (openDebt > 0 && extraAvailable >= openDebt) {
      monthToPay = monthLabel(item.month);
      break;
    }
  }

  qs('#debtSuggestion').innerHTML = openDebt > 0
    ? `Pela projeção de lucros líquidos, sua dívida total pode ser zerada por volta de <b>${escapeHtml(monthToPay)}</b>.`
    : 'Nenhuma dívida aberta neste mês.';
}

function renderSelects() {
  const options = state.cartoes.map(card => `<option value="${escapeHtml(card.id)}">${escapeHtml(card.nome)}${card.banco ? ` - ${escapeHtml(card.banco)}` : ''}</option>`).join('');
  qsa('select[name="cartaoId"]').forEach(s => s.innerHTML = options || '<option value="">Cadastre um cartão</option>');
}

function renderTable(selector, rows, cols, entity, opts = {}) {
  const target = qs(selector);
  if (!target) return;
  if (!rows.length) { target.innerHTML = '<div class="empty">Vazio.</div>'; return; }

  const header = cols.map(c => `<th>${escapeHtml(c.label)}</th>`).join('') + '<th>Ações</th>';
  const body = rows.map(r => {
    const cells = cols.map(c => `<td data-label="${escapeHtml(c.label)}">${c.render ? c.render(r) : escapeHtml(r[c.key] || '-')}</td>`).join('');
    const editBtn = opts.edit === false ? '' : `<button class="btn ghost" data-edit="${entity}" data-id="${escapeHtml(r.id)}">Editar</button>`;
    const statusBtn = opts.status ? `<button class="btn soft" data-status="${entity}" data-id="${escapeHtml(r.id)}">Status</button>` : '';
    return `<tr>${cells}<td data-label="Ações"><div class="actions">${editBtn}${statusBtn}<button class="btn danger" data-delete="${entity}" data-id="${escapeHtml(r.id)}">Excluir</button></div></td></tr>`;
  }).join('');

  target.innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function renderTables() {
  renderTable('#cartoesTable', state.cartoes, [{ label: 'Cartão', key: 'nome' }, { label: 'Venc.', key: 'vencimento' }, { label: 'Limite', render: r => brl(r.limite) }], 'cartoes');
  renderTable('#faturasTable', [...state.faturas].sort((a, b) => String(b.mes || '').localeCompare(String(a.mes || ''))), [{ label: 'Mês', render: r => monthLabel(r.mes) }, { label: 'Cartão', render: r => escapeHtml(cardName(r.cartaoId)) }, { label: 'Valor', render: r => brl(r.valor) }, { label: 'Status', render: r => statusTag(r.status) }], 'faturas', { status: true });
  renderTable('#contasTable', state.contas, [{ label: 'Conta', key: 'descricao' }, { label: 'Venc.', key: 'data' }, { label: 'Valor', render: r => brl(r.valor) }, { label: 'Status', render: r => statusTag(r.status) }], 'contas', { status: true });
  renderTable('#gastosTable', state.gastos, [{ label: 'Data', key: 'data' }, { label: 'Gasto', key: 'descricao' }, { label: 'Valor', render: r => brl(r.valor) }, { label: 'Cat.', key: 'categoria' }], 'gastos');
  renderTable('#receitasTable', state.receitas, [{ label: 'Data', key: 'data' }, { label: 'Origem', key: 'descricao' }, { label: 'Valor', render: r => brl(r.valor) }, { label: 'Tipo', key: 'tipo' }], 'receitas');
  
  // Na aba de Dívidas exibe a dívida ATUAL para o mês corrente para referência.
  renderTable('#dividasTable', state.dividas, [
    { label: 'Dívida', key: 'nome' },
    { label: 'Aberto Hoje', render: r => brl(getDebtStateInMonth(r, currentMonth()).remainingBefore) },
    { label: 'Mensal', render: r => brl(r.pagamentoMensal) },
    { label: 'Status', render: r => statusTag(r.status) }
  ], 'dividas', { status: true });
  renderTable('#comprovantesTable', state.comprovantes, [{ label: 'Data', key: 'data' }, { label: 'Tipo', key: 'tipoLancamento' }, { label: 'Local', key: 'estabelecimento' }, { label: 'Valor', render: r => brl(r.valor) }], 'comprovantes', { edit: false });
}

function renderProjection() {
  const rows = projectionRows(12);
  qs('#projectionTable').innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr><th>Mês</th><th>Entradas</th><th>Faturas</th><th>Contas</th><th>Gastos</th><th>Dívidas</th><th>Saídas</th><th>Saldo</th><th>Acumulado</th></tr></thead><tbody>${rows.map(r => `<tr class="${r.saldo >= 0 ? 'positive-row' : 'negative-row'}"><td data-label="Mês"><b>${monthLabel(r.month)}</b></td><td data-label="Entradas">${brl(r.receitas)}</td><td data-label="Faturas">${brl(r.faturas)}</td><td data-label="Contas">${brl(r.contas)}</td><td data-label="Gastos">${brl(r.gastos)}</td><td data-label="Dívidas">${brl(r.dividas)}</td><td data-label="Saídas">${brl(r.saidas)}</td><td data-label="Saldo"><b>${brl(r.saldo)}</b></td><td data-label="Acumulado"><b>${brl(r.acumulado)}</b></td></tr>`).join('')}</tbody></table></div>`;
}

function renderMonthly() {
  const totals = monthTotals(activeMonth);
  qs('#monthlySummary').innerHTML = [['Entradas', totals.receitas], ['Saídas', totals.saidas], ['Resultado', totals.saldo], ['Mês', monthLabel(activeMonth)]].map(([l, v]) => `<article class="card metric ${typeof v === 'number' && v >= 0 ? 'positive' : 'negative'}"><span>${escapeHtml(l)}</span><strong>${typeof v === 'number' ? brl(v) : escapeHtml(v)}</strong></article>`).join('');

  const listBlock = (items, renderer) => items.length ? `<div class="mini-list">${items.map(renderer).join('')}</div>` : '<div class="empty">Sem registros.</div>';
  qs('#monthFaturas').innerHTML = listBlock(state.faturas.filter(i => i.mes === activeMonth && String(i.status).toLowerCase() !== 'cancelada'), i => `<div class="mini-item"><b>${escapeHtml(cardName(i.cartaoId))}</b><span>${brl(i.valor)}</span></div>`);
  qs('#monthContas').innerHTML = listBlock(state.contas.filter(i => String(i.status).toLowerCase() !== 'cancelada').filter(i => i.tipo === 'fixa' ? recurringFrom(i.data, activeMonth) : sameMonth(i.data, activeMonth)), i => `<div class="mini-item"><b>${escapeHtml(i.descricao)}</b><span>${brl(i.valor)}</span></div>`);
  qs('#monthGastos').innerHTML = listBlock(state.gastos.filter(i => sameMonth(i.data, activeMonth)), i => `<div class="mini-item"><b>${escapeHtml(i.descricao)}</b><span>${brl(i.valor)}</span></div>`);
  qs('#monthReceitas').innerHTML = listBlock(state.receitas.filter(i => i.tipo === 'recorrente' ? recurringFrom(i.data, activeMonth) : sameMonth(i.data, activeMonth)), i => `<div class="mini-item"><b>${escapeHtml(i.descricao)}</b><span>${brl(i.valor)}</span></div>`);
}

function renderAll() {
  setActiveMonth(activeMonth);
  renderSelects();
  renderDashboard();
  renderTables();
  renderProjection();
  renderMonthly();
}

function handleMonthChange(event) {
  setActiveMonth(event.target.value);
  renderDashboard();
  renderMonthly();
}

function bindForms() {
  const forms = [['cartaoForm', 'cartoes'], ['faturaForm', 'faturas'], ['contaForm', 'contas'], ['gastoForm', 'gastos'], ['receitaForm', 'receitas'], ['dividaForm', 'dividas']];
  forms.forEach(([id, entity]) => {
    qs(`#${id}`)?.addEventListener('submit', e => {
      e.preventDefault();
      try { upsert(entity, formData(e.target)); e.target.reset(); queueSync('Salvo com sucesso'); } catch (err) { toast(err.message, 'err'); }
    });
  });
}

function bindGlobalActions() {
  qsa('.tab').forEach(b => b.addEventListener('click', () => openTab(b.dataset.tab)));
  qsa('[data-open-tab]').forEach(b => b.addEventListener('click', () => openTab(b.dataset.openTab)));
  qs('#syncNowBtn')?.addEventListener('click', () => queueSync('Sincronização manual'));
  qs('#monthFilter')?.addEventListener('change', handleMonthChange);
  qs('#dashMonthFilter')?.addEventListener('change', handleMonthChange);

  document.addEventListener('click', e => {
    const editBtn = e.target.closest('[data-edit]');
    const delBtn = e.target.closest('[data-delete]');
    const statusBtn = e.target.closest('[data-status]');

    if (editBtn) {
      const entity = editBtn.dataset.edit;
      const item = state[entity]?.find(r => r.id === editBtn.dataset.id);
      const form = document.querySelector(`[data-entity="${entity}"]`);
      if (item && form) { openTab(ENTITY_TO_TAB[entity]); fillForm(form, item); }
    }
    if (delBtn && confirm('Excluir registro?')) {
      removeItem(delBtn.dataset.delete, delBtn.dataset.id);
      queueSync('Excluído');
    }
    if (statusBtn) {
      const entity = statusBtn.dataset.status;
      const item = state[entity]?.find(r => r.id === statusBtn.dataset.id);
      if (item) {
        item.status = entity === 'dividas' ? (item.status === 'quitada' ? 'aberta' : 'quitada') : (item.status === 'paga' ? 'pendente' : 'paga');
        item.updatedAt = new Date().toISOString();
        queueSync('Status atualizado');
      }
    }
  });
}

function openTab(id) {
  qsa('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === id));
  qsa('.panel').forEach(p => p.classList.toggle('active', p.id === id));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

document.addEventListener('DOMContentLoaded', async () => {
  setActiveMonth(activeMonth);
  bindForms();
  bindGlobalActions();
  renderAll();
  await loadFromServer();
});