/**
 * kawagury-coffee — Google Apps Script backend
 *
 * 日単位の「お昼のドリップ」要否集計
 *
 * Spreadsheet tabs:
 *   Config: key | value
 *   Days: date | status   (営業中 / お休み)
 *   Entries: id | date | createdAt | name | need | note | active
 */

var SHEET_CONFIG = 'Config';
var SHEET_DAYS = 'Days';
var SHEET_ENTRIES = 'Entries';
var NEEDS = ['必要', '不要'];
var DAY_STATUSES = ['営業中', 'お休み'];
var TZ = 'Asia/Tokyo';

function doGet(e) {
  return handle_(e, 'GET');
}

function doPost(e) {
  return handle_(e, 'POST');
}

function handle_(e, method) {
  try {
    ensureSheets_();
    var params = parseParams_(e, method);
    var action = String(params.action || 'list');

    if (action === 'list') {
      return json_(listPayload_(params.date));
    }
    if (action === 'add') {
      return json_(addEntry_(params));
    }
    if (action === 'update') {
      requirePin_(params);
      return json_(updateEntry_(params));
    }
    if (action === 'remove') {
      requirePin_(params);
      return json_(removeEntry_(params));
    }
    if (action === 'setDay') {
      requirePin_(params);
      return json_(setDay_(params));
    }
    return json_({ ok: false, error: 'unknown_action' });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

function parseParams_(e, method) {
  var params = {};
  if (e && e.parameter) {
    Object.keys(e.parameter).forEach(function (k) {
      params[k] = e.parameter[k];
    });
  }
  if (method === 'POST' && e && e.postData && e.postData.contents) {
    try {
      var body = JSON.parse(e.postData.contents);
      Object.keys(body).forEach(function (k) {
        params[k] = body[k];
      });
    } catch (ignore) {}
  }
  return params;
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function todayJst_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
}

function normalizeDate_(value) {
  var raw = String(value || '').trim();
  if (!raw) return todayJst_();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  throw new Error('bad_date');
}

function ensureSheets_() {
  var ss = ss_();

  var config = ss.getSheetByName(SHEET_CONFIG);
  if (!config) {
    config = ss.insertSheet(SHEET_CONFIG);
    config.getRange(1, 1, 1, 2).setValues([['key', 'value']]);
    config.getRange(2, 1, 3, 2).setValues([
      ['title', 'お昼のドリップ'],
      ['subtitle', 'その日の要否を書いて共有'],
      ['organizerPin', '1234']
    ]);
  } else {
    // Keep existing pin; ensure title defaults exist
    var map = configMap_();
    if (!map.title) setConfig_('title', 'お昼のドリップ');
    if (!map.subtitle) setConfig_('subtitle', 'その日の要否を書いて共有');
    if (!map.organizerPin) setConfig_('organizerPin', '1234');
  }

  if (!ss.getSheetByName(SHEET_DAYS)) {
    var days = ss.insertSheet(SHEET_DAYS);
    days.getRange(1, 1, 1, 2).setValues([['date', 'status']]);
  }

  if (!ss.getSheetByName(SHEET_ENTRIES)) {
    var entries = ss.insertSheet(SHEET_ENTRIES);
    entries.getRange(1, 1, 1, 7).setValues([[
      'id', 'date', 'createdAt', 'name', 'need', 'note', 'active'
    ]]);
  }

  var sheet1 = ss.getSheetByName('シート1') || ss.getSheetByName('Sheet1');
  if (sheet1 && ss.getSheets().length > 1) {
    ss.deleteSheet(sheet1);
  }
}

function configMap_() {
  var sheet = ss_().getSheetByName(SHEET_CONFIG);
  var values = sheet.getDataRange().getValues();
  var map = {};
  for (var i = 1; i < values.length; i++) {
    var key = String(values[i][0] || '').trim();
    if (key) map[key] = String(values[i][1] == null ? '' : values[i][1]);
  }
  return map;
}

function setConfig_(key, value) {
  var sheet = ss_().getSheetByName(SHEET_CONFIG);
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === key) {
      sheet.getRange(i + 1, 2).setValue(value);
      return;
    }
  }
  sheet.appendRow([key, value]);
}

function getDayStatus_(date) {
  var sheet = ss_().getSheetByName(SHEET_DAYS);
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var cell = values[i][0];
    var d = cell instanceof Date
      ? Utilities.formatDate(cell, TZ, 'yyyy-MM-dd')
      : String(cell || '').trim();
    if (d === date) {
      var status = String(values[i][1] || '').trim();
      if (DAY_STATUSES.indexOf(status) !== -1) return status;
    }
  }
  // 未設定の日は営業中扱い
  return '営業中';
}

function upsertDay_(date, status) {
  var sheet = ss_().getSheetByName(SHEET_DAYS);
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var cell = values[i][0];
    var d = cell instanceof Date
      ? Utilities.formatDate(cell, TZ, 'yyyy-MM-dd')
      : String(cell || '').trim();
    if (d === date) {
      sheet.getRange(i + 1, 2).setValue(status);
      return;
    }
  }
  sheet.appendRow([date, status]);
}

function listEntriesForDate_(date) {
  var sheet = ss_().getSheetByName(SHEET_ENTRIES);
  var values = sheet.getDataRange().getValues();
  var list = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (String(row[6]) === '0' || String(row[6]).toLowerCase() === 'false') continue;
    var rowDate = row[1] instanceof Date
      ? Utilities.formatDate(row[1], TZ, 'yyyy-MM-dd')
      : String(row[1] || '').trim();
    if (rowDate !== date) continue;
    list.push({
      id: String(row[0]),
      date: rowDate,
      createdAt: String(row[2]),
      name: String(row[3]),
      need: String(row[4]),
      note: String(row[5] || '')
    });
  }
  return list;
}

function countByNeed_(entries) {
  var counts = { '必要': 0, '不要': 0, total: entries.length };
  entries.forEach(function (p) {
    if (counts[p.need] != null) counts[p.need]++;
  });
  return counts;
}

function listPayload_(dateParam) {
  var date = normalizeDate_(dateParam);
  var cfg = configMap_();
  var entries = listEntriesForDate_(date);
  var dayStatus = getDayStatus_(date);
  return {
    ok: true,
    day: {
      date: date,
      status: dayStatus,
      title: cfg.title || 'お昼のドリップ',
      subtitle: cfg.subtitle || ''
    },
    entries: entries,
    counts: countByNeed_(entries)
  };
}

function addEntry_(params) {
  var date = normalizeDate_(params.date);
  var dayStatus = getDayStatus_(date);
  if (dayStatus === 'お休み') throw new Error('day_closed');

  var name = String(params.name || '').trim();
  var need = String(params.need || '必要').trim();
  var note = String(params.note || '').trim();
  if (!name) throw new Error('name_required');
  if (NEEDS.indexOf(need) === -1) need = '必要';
  if (name.length > 40) throw new Error('name_too_long');
  if (note.length > 120) throw new Error('note_too_long');

  var id = Utilities.getUuid();
  var createdAt = new Date().toISOString();
  ss_().getSheetByName(SHEET_ENTRIES).appendRow([
    id, date, createdAt, name, need, note, 1
  ]);
  return listPayload_(date);
}

function findEntryRow_(id) {
  var sheet = ss_().getSheetByName(SHEET_ENTRIES);
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === id) return i + 1;
  }
  return -1;
}

function requirePin_(params) {
  var cfg = configMap_();
  var expected = String(cfg.organizerPin || '');
  var given = String(params.pin || '');
  if (!expected || given !== expected) throw new Error('invalid_pin');
}

function updateEntry_(params) {
  var id = String(params.id || '');
  var row = findEntryRow_(id);
  if (row < 0) throw new Error('not_found');
  var sheet = ss_().getSheetByName(SHEET_ENTRIES);
  var date = sheet.getRange(row, 2).getValue();
  var dateStr = date instanceof Date
    ? Utilities.formatDate(date, TZ, 'yyyy-MM-dd')
    : String(date || '');

  if (params.name != null) {
    var name = String(params.name).trim();
    if (!name) throw new Error('name_required');
    sheet.getRange(row, 4).setValue(name);
  }
  if (params.need != null) {
    var need = String(params.need).trim();
    if (NEEDS.indexOf(need) === -1) throw new Error('bad_need');
    sheet.getRange(row, 5).setValue(need);
  }
  if (params.note != null) {
    sheet.getRange(row, 6).setValue(String(params.note).trim());
  }
  return listPayload_(params.date || dateStr);
}

function removeEntry_(params) {
  var id = String(params.id || '');
  var row = findEntryRow_(id);
  if (row < 0) throw new Error('not_found');
  var sheet = ss_().getSheetByName(SHEET_ENTRIES);
  var date = sheet.getRange(row, 2).getValue();
  var dateStr = date instanceof Date
    ? Utilities.formatDate(date, TZ, 'yyyy-MM-dd')
    : String(date || '');
  sheet.getRange(row, 7).setValue(0);
  return listPayload_(params.date || dateStr);
}

function setDay_(params) {
  var date = normalizeDate_(params.date);
  var status = String(params.status || '').trim();
  if (DAY_STATUSES.indexOf(status) === -1) throw new Error('bad_day_status');
  upsertDay_(date, status);
  return listPayload_(date);
}
