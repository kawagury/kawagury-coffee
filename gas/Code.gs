/**
 * kawagury-coffee — Google Apps Script backend
 *
 * 日単位の「お昼のドリップ」要否集計
 *
 * Spreadsheet tabs:
 *   Config: key | value
 *   Days: date | status | updatedAt | deadline   (営業中 / お休み, deadline は HH:mm)
 *   Entries: id | date | createdAt | name | need | note | active | editToken
 *
 * editToken は一覧には出さない。送信直後のレスポンスと selfUpdate/selfRemove のみで使う。
 * 締切以降の記入も受け付けるが、一覧では late として返す。
 * Days 未登録の日付は status=未設定。管理者が反映するまで営業中／お休みにはならない。
 * お休みの日は要否は受け付けず、コメント（ひとこと）のみ受け付ける。
 * 過去日は要否の変更・削除を受け付けず、コメントの追記のみ受け付ける。
 */

var APP_VERSION = '1.11.0'; // version.js と揃える
var SHEET_CONFIG = 'Config';
var SHEET_DAYS = 'Days';
var SHEET_ENTRIES = 'Entries';
var NEEDS = ['必要', '不要'];
var COMMENT_NEED = 'コメント';
var DAY_STATUSES = ['営業中', 'お休み'];
var STATUS_UNSET = '未設定';
var TZ = 'Asia/Tokyo';
var DEFAULT_DEADLINE = '12:50';
var HISTORY_DEFAULT_DAYS = 60;
var HISTORY_MAX_DAYS = 180;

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
    if (action === 'selfUpdate') {
      return json_(selfUpdateEntry_(params));
    }
    if (action === 'selfRemove') {
      return json_(selfRemoveEntry_(params));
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
    if (action === 'changePin') {
      requirePin_(params);
      return json_(changePin_(params));
    }
    if (action === 'history') {
      requirePin_(params);
      return json_(historyPayload_(params));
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
      ['subtitle', '本日の要否を書いて共有'],
      ['organizerPin', '1234']
    ]);
  } else {
    var map = configMap_();
    if (!map.title) setConfig_('title', 'お昼のドリップ');
    if (!map.subtitle || map.subtitle === 'その日の要否を書いて共有') {
      setConfig_('subtitle', '本日の要否を書いて共有');
    }
    if (!map.organizerPin) setConfig_('organizerPin', '1234');
  }

  var daysSheet = ss.getSheetByName(SHEET_DAYS);
  if (!daysSheet) {
    daysSheet = ss.insertSheet(SHEET_DAYS);
    daysSheet.getRange(1, 1, 1, 4).setValues([['date', 'status', 'updatedAt', 'deadline']]);
  } else {
    ensureDaysHeaders_(daysSheet);
  }

  var entries = ss.getSheetByName(SHEET_ENTRIES);
  if (!entries) {
    entries = ss.insertSheet(SHEET_ENTRIES);
    entries.getRange(1, 1, 1, 8).setValues([[
      'id', 'date', 'createdAt', 'name', 'need', 'note', 'active', 'editToken'
    ]]);
  } else {
    var lastCol = Math.max(entries.getLastColumn(), 1);
    var headers = entries.getRange(1, 1, 1, lastCol).getValues()[0];
    var hasToken = false;
    for (var h = 0; h < headers.length; h++) {
      if (String(headers[h]) === 'editToken') hasToken = true;
    }
    if (!hasToken) {
      entries.getRange(1, 8).setValue('editToken');
    }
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

function ensureDaysHeaders_(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var hasUpdated = false;
  var hasDeadline = false;
  for (var h = 0; h < headers.length; h++) {
    var name = String(headers[h]);
    if (name === 'updatedAt') hasUpdated = true;
    if (name === 'deadline') hasDeadline = true;
  }
  if (!hasUpdated) sheet.getRange(1, 3).setValue('updatedAt');
  if (!hasDeadline) sheet.getRange(1, 4).setValue('deadline');
}

function dayRowDate_(cell) {
  return cell instanceof Date
    ? Utilities.formatDate(cell, TZ, 'yyyy-MM-dd')
    : String(cell || '').trim();
}

function dayUpdatedAt_(cell) {
  if (cell instanceof Date) return cell.toISOString();
  var raw = String(cell || '').trim();
  return raw || '';
}

function pad2_(n) {
  return (n < 10 ? '0' : '') + n;
}

function normalizeDeadline_(value, required) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, TZ, 'HH:mm');
  }
  var raw = String(value == null ? '' : value).trim();
  if (!raw) {
    if (required) throw new Error('bad_deadline');
    return DEFAULT_DEADLINE;
  }
  var m = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) {
    if (required) throw new Error('bad_deadline');
    return DEFAULT_DEADLINE;
  }
  var hh = parseInt(m[1], 10);
  var mm = parseInt(m[2], 10);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    if (required) throw new Error('bad_deadline');
    return DEFAULT_DEADLINE;
  }
  return pad2_(hh) + ':' + pad2_(mm);
}

function deadlineMinutes_(hhmm) {
  var parts = String(hhmm).split(':');
  return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
}

function createdAtJstMinutes_(createdAt) {
  var d = createdAt instanceof Date ? createdAt : new Date(String(createdAt || ''));
  if (isNaN(d.getTime())) return -1;
  var hm = Utilities.formatDate(d, TZ, 'HH:mm');
  return deadlineMinutes_(hm);
}

function createdAtJstDate_(createdAt) {
  var d = createdAt instanceof Date ? createdAt : new Date(String(createdAt || ''));
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
}

function isEntryLate_(createdAt, date, deadline) {
  var createdDate = createdAtJstDate_(createdAt);
  if (!createdDate) return false;
  // 対象日より後に作られた行も遅れ扱い
  if (createdDate > date) return true;
  if (createdDate < date) return false;
  var createdMin = createdAtJstMinutes_(createdAt);
  if (createdMin < 0) return false;
  return createdMin >= deadlineMinutes_(deadline);
}

function normalizeDayStatus_(value) {
  var status = String(value || '').trim();
  if (DAY_STATUSES.indexOf(status) !== -1) return status;
  return STATUS_UNSET;
}

function getDayRecord_(date) {
  var sheet = ss_().getSheetByName(SHEET_DAYS);
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (dayRowDate_(values[i][0]) !== date) continue;
    return {
      date: date,
      status: normalizeDayStatus_(values[i][1]),
      updatedAt: dayUpdatedAt_(values[i][2]),
      deadline: normalizeDeadline_(values[i][3], false)
    };
  }
  return {
    date: date,
    status: STATUS_UNSET,
    updatedAt: '',
    deadline: DEFAULT_DEADLINE
  };
}

function getDayStatus_(date) {
  return getDayRecord_(date).status;
}

function upsertDay_(date, status, deadline) {
  var sheet = ss_().getSheetByName(SHEET_DAYS);
  var values = sheet.getDataRange().getValues();
  var nowIso = new Date().toISOString();
  var dl = normalizeDeadline_(deadline, true);
  for (var i = 1; i < values.length; i++) {
    if (dayRowDate_(values[i][0]) === date) {
      // getRange(row, column, numRows, numColumns)
      sheet.getRange(i + 1, 2, 1, 3).setValues([[status, nowIso, dl]]);
      return;
    }
  }
  sheet.appendRow([date, status, nowIso, dl]);
}

function listEntriesForDate_(date, deadline) {
  var sheet = ss_().getSheetByName(SHEET_ENTRIES);
  var values = sheet.getDataRange().getValues();
  var dl = normalizeDeadline_(deadline, false);
  var list = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (String(row[6]) === '0' || String(row[6]).toLowerCase() === 'false') continue;
    var rowDate = row[1] instanceof Date
      ? Utilities.formatDate(row[1], TZ, 'yyyy-MM-dd')
      : String(row[1] || '').trim();
    if (rowDate !== date) continue;
    var createdAt = row[2] instanceof Date ? row[2].toISOString() : String(row[2] || '');
    list.push({
      id: String(row[0]),
      date: rowDate,
      createdAt: createdAt,
      name: String(row[3]),
      need: String(row[4]),
      note: String(row[5] || ''),
      late: isEntryLate_(row[2], date, dl)
    });
  }
  return list;
}

function countByNeed_(entries) {
  var counts = { '必要': 0, '不要': 0, 'コメント': 0, total: entries.length };
  entries.forEach(function (p) {
    if (counts[p.need] != null) counts[p.need]++;
  });
  return counts;
}

function listPayload_(dateParam) {
  var date = normalizeDate_(dateParam);
  var cfg = configMap_();
  var day = getDayRecord_(date);
  var entries = listEntriesForDate_(date, day.deadline);
  return {
    ok: true,
    version: APP_VERSION,
    day: {
      date: date,
      status: day.status,
      updatedAt: day.updatedAt || '',
      deadline: day.deadline || DEFAULT_DEADLINE,
      title: cfg.title || 'お昼のドリップ',
      subtitle: cfg.subtitle || ''
    },
    entries: entries,
    counts: countByNeed_(entries)
  };
}

function shiftDate_(isoDate, deltaDays) {
  var parts = String(isoDate).split('-').map(Number);
  var d = new Date(parts[0], parts[1] - 1, parts[2]);
  d.setDate(d.getDate() + deltaDays);
  return Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
}

function countEntriesByDate_(fromDate, toDate) {
  var sheet = ss_().getSheetByName(SHEET_ENTRIES);
  var values = sheet.getDataRange().getValues();
  var map = {};
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (String(row[6]) === '0' || String(row[6]).toLowerCase() === 'false') continue;
    var rowDate = row[1] instanceof Date
      ? Utilities.formatDate(row[1], TZ, 'yyyy-MM-dd')
      : String(row[1] || '').trim();
    if (!rowDate || rowDate < fromDate || rowDate > toDate) continue;
    if (!map[rowDate]) map[rowDate] = { '必要': 0, '不要': 0, 'コメント': 0, total: 0 };
    var need = String(row[4] || '');
    if (map[rowDate][need] != null) map[rowDate][need]++;
    map[rowDate].total++;
  }
  return map;
}

function historyPayload_(params) {
  var days = parseInt(params.days, 10);
  if (isNaN(days) || days < 1) days = HISTORY_DEFAULT_DAYS;
  if (days > HISTORY_MAX_DAYS) days = HISTORY_MAX_DAYS;

  var end = todayJst_();
  var start = shiftDate_(end, -(days - 1));
  var countsMap = countEntriesByDate_(start, end);
  var sheet = ss_().getSheetByName(SHEET_DAYS);
  var values = sheet.getDataRange().getValues();
  var byDate = {};

  for (var i = 1; i < values.length; i++) {
    var d = dayRowDate_(values[i][0]);
    if (!d || d < start || d > end) continue;
    byDate[d] = {
      date: d,
      status: normalizeDayStatus_(values[i][1]),
      updatedAt: dayUpdatedAt_(values[i][2]),
      deadline: normalizeDeadline_(values[i][3], false),
      counts: countsMap[d] || { '必要': 0, '不要': 0, 'コメント': 0, total: 0 }
    };
  }

  var list = [];
  for (var offset = 0; offset < days; offset++) {
    var date = shiftDate_(end, -offset);
    if (byDate[date]) {
      list.push(byDate[date]);
    } else if (countsMap[date]) {
      list.push({
        date: date,
        status: STATUS_UNSET,
        updatedAt: '',
        deadline: DEFAULT_DEADLINE,
        counts: countsMap[date]
      });
    }
  }

  return {
    ok: true,
    version: APP_VERSION,
    range: { from: start, to: end, days: days },
    days: list
  };
}

function isPastDate_(date) {
  return date < todayJst_();
}

function addEntry_(params) {
  var date = normalizeDate_(params.date);
  var dayStatus = getDayStatus_(date);
  var closed = dayStatus === 'お休み';
  var past = isPastDate_(date);
  var commentOnly = closed || past;

  var name = String(params.name || '').trim();
  var need = String(params.need || '必要').trim();
  var note = String(params.note || '').trim();
  if (!name) throw new Error('name_required');
  if (name.length > 40) throw new Error('name_too_long');
  if (note.length > 120) throw new Error('note_too_long');
  if (commentOnly) {
    if (!note) throw new Error('note_required');
    need = COMMENT_NEED;
  } else if (NEEDS.indexOf(need) === -1) {
    need = '必要';
  }

  var id = Utilities.getUuid();
  var editToken = Utilities.getUuid();
  var createdAt = new Date().toISOString();
  ss_().getSheetByName(SHEET_ENTRIES).appendRow([
    id, date, createdAt, name, need, note, 1, editToken
  ]);

  var payload = listPayload_(date);
  payload.id = id;
  payload.editToken = editToken;
  payload.mine = { id: id, name: name, need: need, note: note, date: date };
  return payload;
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

function requireEditToken_(row, params) {
  var sheet = ss_().getSheetByName(SHEET_ENTRIES);
  var expected = String(sheet.getRange(row, 8).getValue() || '');
  var given = String(params.editToken || '');
  if (!expected || !given || expected !== given) {
    throw new Error('invalid_edit_token');
  }
  if (String(sheet.getRange(row, 7).getValue()) === '0') {
    throw new Error('not_found');
  }
}

function writeEntryFields_(row, params) {
  var sheet = ss_().getSheetByName(SHEET_ENTRIES);
  if (params.name != null) {
    var name = String(params.name).trim();
    if (!name) throw new Error('name_required');
    if (name.length > 40) throw new Error('name_too_long');
    sheet.getRange(row, 4).setValue(name);
  }
  if (params.need != null) {
    var need = String(params.need).trim();
    if (NEEDS.indexOf(need) === -1 && need !== COMMENT_NEED) throw new Error('bad_need');
    sheet.getRange(row, 5).setValue(need);
  }
  if (params.note != null) {
    var note = String(params.note).trim();
    if (params.requireNote && !note) throw new Error('note_required');
    if (note.length > 120) throw new Error('note_too_long');
    sheet.getRange(row, 6).setValue(note);
  }
}

function entryDateStr_(row) {
  var sheet = ss_().getSheetByName(SHEET_ENTRIES);
  var date = sheet.getRange(row, 2).getValue();
  return date instanceof Date
    ? Utilities.formatDate(date, TZ, 'yyyy-MM-dd')
    : String(date || '');
}

function selfUpdateEntry_(params) {
  var id = String(params.id || '');
  var row = findEntryRow_(id);
  if (row < 0) throw new Error('not_found');
  requireEditToken_(row, params);

  var dateStr = entryDateStr_(row);
  if (isPastDate_(dateStr)) throw new Error('past_locked');
  var closed = getDayStatus_(dateStr) === 'お休み';
  if (closed) {
    params.need = COMMENT_NEED;
    params.requireNote = true;
    if (params.note == null) {
      params.note = String(ss_().getSheetByName(SHEET_ENTRIES).getRange(row, 6).getValue() || '');
    }
  } else if (params.need != null && String(params.need).trim() === COMMENT_NEED) {
    throw new Error('bad_need');
  }

  writeEntryFields_(row, params);
  var payload = listPayload_(params.date || dateStr);
  payload.id = id;
  payload.editToken = String(params.editToken);
  payload.mine = {
    id: id,
    name: String(ss_().getSheetByName(SHEET_ENTRIES).getRange(row, 4).getValue()),
    need: String(ss_().getSheetByName(SHEET_ENTRIES).getRange(row, 5).getValue()),
    note: String(ss_().getSheetByName(SHEET_ENTRIES).getRange(row, 6).getValue() || ''),
    date: dateStr
  };
  return payload;
}

function selfRemoveEntry_(params) {
  var id = String(params.id || '');
  var row = findEntryRow_(id);
  if (row < 0) throw new Error('not_found');
  requireEditToken_(row, params);

  var dateStr = entryDateStr_(row);
  if (isPastDate_(dateStr)) throw new Error('past_locked');
  ss_().getSheetByName(SHEET_ENTRIES).getRange(row, 7).setValue(0);
  return listPayload_(params.date || dateStr);
}

function updateEntry_(params) {
  var id = String(params.id || '');
  var row = findEntryRow_(id);
  if (row < 0) throw new Error('not_found');
  var dateStr = entryDateStr_(row);
  writeEntryFields_(row, params);
  return listPayload_(params.date || dateStr);
}

function removeEntry_(params) {
  var id = String(params.id || '');
  var row = findEntryRow_(id);
  if (row < 0) throw new Error('not_found');
  var dateStr = entryDateStr_(row);
  ss_().getSheetByName(SHEET_ENTRIES).getRange(row, 7).setValue(0);
  return listPayload_(params.date || dateStr);
}

function setDay_(params) {
  var date = normalizeDate_(params.date);
  var status = String(params.status || '').trim();
  if (DAY_STATUSES.indexOf(status) === -1) throw new Error('bad_day_status');
  var deadline = params.deadline != null && String(params.deadline).trim() !== ''
    ? normalizeDeadline_(params.deadline, true)
    : (getDayRecord_(date).deadline || DEFAULT_DEADLINE);
  upsertDay_(date, status, deadline);
  return listPayload_(date);
}

function changePin_(params) {
  var next = String(params.newPin || '').trim();
  if (!next) throw new Error('new_pin_required');
  if (next.length < 4 || next.length > 32) throw new Error('bad_new_pin');
  if (!/^[0-9A-Za-z_-]+$/.test(next)) throw new Error('bad_new_pin');
  setConfig_('organizerPin', next);
  var payload = listPayload_(params.date);
  payload.pinChanged = true;
  return payload;
}
