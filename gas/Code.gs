/**
 * kawagury-coffee — Google Apps Script backend
 *
 * Setup:
 * 1. Create a Google Spreadsheet
 * 2. Extensions → Apps Script → paste this file
 * 3. Run ensureSheets_() once (or just deploy; first request creates sheets)
 * 4. Deploy → New deployment → Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Copy the Web App URL into config.js as API_URL
 *
 * Spreadsheet tabs:
 *   Config: key | value
 *   Participants: id | createdAt | name | status | note | active
 */

var SHEET_CONFIG = 'Config';
var SHEET_PARTICIPANTS = 'Participants';
var STATUSES = ['参加', '未定', '欠席'];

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
      return json_(listPayload_());
    }
    if (action === 'add') {
      return json_(addParticipant_(params));
    }
    if (action === 'update') {
      requirePin_(params);
      return json_(updateParticipant_(params));
    }
    if (action === 'remove') {
      requirePin_(params);
      return json_(removeParticipant_(params));
    }
    if (action === 'meta') {
      requirePin_(params);
      return json_(updateMeta_(params));
    }
    return json_({ ok: false, error: 'unknown_action' }, 400);
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) }, 500);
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
    var raw = e.postData.contents;
    try {
      var body = JSON.parse(raw);
      Object.keys(body).forEach(function (k) {
        params[k] = body[k];
      });
    } catch (ignore) {
      // text/plain non-JSON: ignore
    }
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

function ensureSheets_() {
  var ss = ss_();
  var config = ss.getSheetByName(SHEET_CONFIG);
  if (!config) {
    config = ss.insertSheet(SHEET_CONFIG);
    config.getRange(1, 1, 1, 2).setValues([['key', 'value']]);
    config.getRange(2, 1, 6, 2).setValues([
      ['title', 'コーヒー会'],
      ['subtitle', 'URL を知っている人だけで共有する出欠表'],
      ['when', ''],
      ['place', ''],
      ['organizerPin', '1234']
    ]);
  }

  var people = ss.getSheetByName(SHEET_PARTICIPANTS);
  if (!people) {
    people = ss.insertSheet(SHEET_PARTICIPANTS);
    people.getRange(1, 1, 1, 6).setValues([[
      'id', 'createdAt', 'name', 'status', 'note', 'active'
    ]]);
  }

  // Drop default Sheet1 if empty leftover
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

function listPayload_() {
  var cfg = configMap_();
  var sheet = ss_().getSheetByName(SHEET_PARTICIPANTS);
  var values = sheet.getDataRange().getValues();
  var participants = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (String(row[5]) === '0' || String(row[5]).toLowerCase() === 'false') continue;
    participants.push({
      id: String(row[0]),
      createdAt: String(row[1]),
      name: String(row[2]),
      status: String(row[3]),
      note: String(row[4] || '')
    });
  }
  return {
    ok: true,
    event: {
      title: cfg.title || 'イベント',
      subtitle: cfg.subtitle || '',
      when: cfg.when || '',
      place: cfg.place || ''
    },
    participants: participants,
    counts: countByStatus_(participants)
  };
}

function countByStatus_(participants) {
  var counts = { '参加': 0, '未定': 0, '欠席': 0, total: participants.length };
  participants.forEach(function (p) {
    if (counts[p.status] != null) counts[p.status]++;
  });
  return counts;
}

function addParticipant_(params) {
  var name = String(params.name || '').trim();
  var status = String(params.status || '参加').trim();
  var note = String(params.note || '').trim();
  if (!name) throw new Error('name_required');
  if (STATUSES.indexOf(status) === -1) status = '参加';
  if (name.length > 40) throw new Error('name_too_long');
  if (note.length > 120) throw new Error('note_too_long');

  var id = Utilities.getUuid();
  var createdAt = new Date().toISOString();
  ss_().getSheetByName(SHEET_PARTICIPANTS).appendRow([
    id, createdAt, name, status, note, 1
  ]);
  var payload = listPayload_();
  return {
    ok: true,
    id: id,
    participants: payload.participants,
    counts: payload.counts,
    event: payload.event
  };
}

function findRowById_(id) {
  var sheet = ss_().getSheetByName(SHEET_PARTICIPANTS);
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
  if (!expected || given !== expected) {
    throw new Error('invalid_pin');
  }
}

function updateParticipant_(params) {
  var id = String(params.id || '');
  var row = findRowById_(id);
  if (row < 0) throw new Error('not_found');
  var sheet = ss_().getSheetByName(SHEET_PARTICIPANTS);
  if (params.name != null) {
    var name = String(params.name).trim();
    if (!name) throw new Error('name_required');
    sheet.getRange(row, 3).setValue(name);
  }
  if (params.status != null) {
    var status = String(params.status).trim();
    if (STATUSES.indexOf(status) === -1) throw new Error('bad_status');
    sheet.getRange(row, 4).setValue(status);
  }
  if (params.note != null) {
    sheet.getRange(row, 5).setValue(String(params.note).trim());
  }
  var payload = listPayload_();
  return { ok: true, participants: payload.participants, counts: payload.counts, event: payload.event };
}

function removeParticipant_(params) {
  var id = String(params.id || '');
  var row = findRowById_(id);
  if (row < 0) throw new Error('not_found');
  ss_().getSheetByName(SHEET_PARTICIPANTS).getRange(row, 6).setValue(0);
  var payload = listPayload_();
  return { ok: true, participants: payload.participants, counts: payload.counts, event: payload.event };
}

function updateMeta_(params) {
  ['title', 'subtitle', 'when', 'place'].forEach(function (key) {
    if (params[key] != null) setConfig_(key, String(params[key]));
  });
  if (params.newPin != null && String(params.newPin).trim()) {
    setConfig_('organizerPin', String(params.newPin).trim());
  }
  return listPayload_();
}
