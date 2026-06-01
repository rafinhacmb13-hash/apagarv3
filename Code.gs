const SHEETS = {
  cartoes: ['id','nome','banco','fechamento','vencimento','limite','observacao','createdAt','updatedAt'],
  faturas: ['id','cartaoId','mes','valor','status','observacao','createdAt','updatedAt'],
  contas: ['id','descricao','valor','data','categoria','tipo','status','observacao','createdAt','updatedAt'],
  gastos: ['id','data','descricao','valor','categoria','formaPagamento','observacao','origemComprovante','createdAt','updatedAt'],
  receitas: ['id','descricao','valor','data','tipo','observacao','formaPagamento','origemComprovante','createdAt','updatedAt'],
  dividas: ['id','nome','valorTotal','valorPago','pagamentoMensal','dataInicial','previsaoQuitacao','status','observacao','createdAt','updatedAt'],
  comprovantes: ['id','tipoLancamento','data','valor','estabelecimento','cnpj','categoria','formaPagamento','observacao','texto','createdAt','updatedAt']
};

const SHEET_NAMES = {
  config: 'Config',
  cartoes: 'Cartoes',
  faturas: 'FaturasCartao',
  contas: 'Contas',
  gastos: 'Gastos',
  receitas: 'Receitas',
  dividas: 'Dividas',
  comprovantes: 'Comprovantes',
  logs: 'Logs'
};

function doGet(e) {
  try {
    criarAbas();
    const action = e && e.parameter && e.parameter.action;
    if (action === 'loadAll') return jsonOutput({ ok: true, data: loadAll_() });
    return jsonOutput({ ok: true, data: { status: 'online', message: 'Apps Script ativo.' } });
  } catch (err) {
    return jsonOutput({ ok: false, error: err.message });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    criarAbas();
    const body = parseBody_(e);
    const action = body.action || 'ping';
    const payload = body.payload || {};

    if (action === 'ping') return jsonOutput({ ok: true, data: { status: 'online', at: new Date().toISOString() } });
    if (action === 'loadAll') return jsonOutput({ ok: true, data: loadAll_() });
    if (action === 'saveAll') {
      saveAll_(payload);
      log_('saveAll', 'Sincronização completa recebida do site');
      return jsonOutput({ ok: true, data: loadAll_() });
    }
    if (action === 'list') return jsonOutput({ ok: true, data: list_(payload.entity) });
    if (action === 'saveRecord') return jsonOutput({ ok: true, data: saveRecord_(payload.entity, payload.record || {}) });
    if (action === 'deleteRecord') return jsonOutput({ ok: true, data: deleteRecord_(payload.entity, payload.id) });
    if (action === 'updateStatus') return jsonOutput({ ok: true, data: updateStatus_(payload.entity, payload.id, payload.status) });

    throw new Error('Ação inválida: ' + action);
  } catch (err) {
    log_('error', err.stack || err.message);
    return jsonOutput({ ok: false, error: err.message });
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
}

function criarAbas() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheet_(ss, SHEET_NAMES.config, ['chave','valor']);
  Object.keys(SHEETS).forEach(key => ensureSheet_(ss, SHEET_NAMES[key], SHEETS[key]));
  ensureSheet_(ss, SHEET_NAMES.logs, ['data','tipo','mensagem']);

  const config = ss.getSheetByName(SHEET_NAMES.config);
  if (config.getLastRow() < 2) {
    config.appendRow(['createdAt', new Date().toISOString()]);
    config.appendRow(['observacao', 'Banco de dados do Controle Financeiro Pessoal']);
  }
}

function loadAll_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const data = { config: readConfig_(ss), cartoes: [], faturas: [], contas: [], gastos: [], receitas: [], dividas: [], comprovantes: [] };
  Object.keys(SHEETS).forEach(key => data[key] = readSheet_(ss.getSheetByName(SHEET_NAMES[key]), SHEETS[key]));
  return data;
}

function saveAll_(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(key => writeSheet_(ss.getSheetByName(SHEET_NAMES[key]), SHEETS[key], payload[key] || []));
  if (payload.config) writeConfig_(ss, payload.config);
}

function list_(entity) {
  assertEntity_(entity);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return readSheet_(ss.getSheetByName(SHEET_NAMES[entity]), SHEETS[entity]);
}

function saveRecord_(entity, record) {
  assertEntity_(entity);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES[entity]);
  const headers = SHEETS[entity];
  const rows = readSheet_(sheet, headers);
  const now = new Date().toISOString();
  const data = Object.assign({}, record, { updatedAt: now });
  if (!data.id) data.id = makeId_();
  if (!data.createdAt) data.createdAt = now;
  const idx = rows.findIndex(item => item.id === data.id);
  if (idx >= 0) rows[idx] = Object.assign({}, rows[idx], data);
  else rows.push(data);
  writeSheet_(sheet, headers, rows);
  log_('saveRecord', entity + ' / ' + data.id);
  return data;
}

function deleteRecord_(entity, id) {
  assertEntity_(entity);
  if (!id) throw new Error('ID não informado.');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES[entity]);
  const headers = SHEETS[entity];
  const rows = readSheet_(sheet, headers).filter(item => item.id !== id);
  writeSheet_(sheet, headers, rows);
  log_('deleteRecord', entity + ' / ' + id);
  return { id: id, deleted: true };
}

function updateStatus_(entity, id, status) {
  assertEntity_(entity);
  if (!id) throw new Error('ID não informado.');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES[entity]);
  const headers = SHEETS[entity];
  const rows = readSheet_(sheet, headers);
  const row = rows.find(item => item.id === id);
  if (!row) throw new Error('Registro não encontrado.');
  row.status = status;
  row.updatedAt = new Date().toISOString();
  writeSheet_(sheet, headers, rows);
  log_('updateStatus', entity + ' / ' + id + ' / ' + status);
  return row;
}

function ensureSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getMaxColumns() < headers.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), headers.length - sheet.getMaxColumns());
  const current = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  const needsHeader = headers.some((header, index) => current[index] !== header);
  if (needsHeader) sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.setFrozenRows(1);
  return sheet;
}

function readSheet_(sheet, headers) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
  return values
    .filter(row => row.some(value => value !== ''))
    .map(row => {
      const obj = {};
      headers.forEach((header, index) => obj[header] = normalizeValue_(row[index]));
      return obj;
    });
}

function writeSheet_(sheet, headers, rows) {
  if (!sheet) return;
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) sheet.getRange(2, 1, lastRow - 1, Math.max(sheet.getLastColumn(), headers.length)).clearContent();
  const safeRows = Array.isArray(rows) ? rows : [];
  if (!safeRows.length) return;
  const values = safeRows.map(row => headers.map(header => row && row[header] !== undefined ? row[header] : ''));
  sheet.getRange(2, 1, values.length, headers.length).setValues(values);
}

function readConfig_(ss) {
  const sheet = ss.getSheetByName(SHEET_NAMES.config);
  const config = {};
  if (!sheet || sheet.getLastRow() < 2) return config;
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues();
  values.forEach(row => { if (row[0]) config[String(row[0])] = normalizeValue_(row[1]); });
  return config;
}

function writeConfig_(ss, config) {
  const sheet = ss.getSheetByName(SHEET_NAMES.config);
  const safe = Object.assign({}, config || {});
  delete safe.apiUrl;
  const rows = Object.keys(safe).map(key => [key, safe[key]]);
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).clearContent();
  if (rows.length) sheet.getRange(2, 1, rows.length, 2).setValues(rows);
}

function parseBody_(e) {
  if (!e || !e.postData || !e.postData.contents) return {};
  const raw = e.postData.contents;
  try { return JSON.parse(raw); } catch (err) {}
  const params = e.parameter || {};
  if (params.payload) return JSON.parse(params.payload);
  return {};
}

function normalizeValue_(value) {
  if (value instanceof Date) return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return value;
}

function assertEntity_(entity) {
  if (!entity || !SHEETS[entity]) throw new Error('Entidade inválida: ' + entity);
}

function makeId_() {
  return 'id_' + new Date().getTime().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
}

function log_(tipo, mensagem) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.logs) || ss.insertSheet(SHEET_NAMES.logs);
    if (sheet.getLastRow() === 0) sheet.appendRow(['data','tipo','mensagem']);
    sheet.appendRow([new Date(), tipo, String(mensagem || '')]);
  } catch (err) {}
}

function jsonOutput(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
