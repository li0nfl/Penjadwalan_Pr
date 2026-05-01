/**
 * ============================================================
 *  SchoolTask — Google Apps Script Backend
 *
 *  CARA DEPLOY YANG BENAR:
 *  1. Simpan kode (Ctrl+S)
 *  2. Deploy → New deployment (BUKAN Manage deployments)
 *  3. Type: Web app
 *  4. Execute as: Me
 *  5. Who has access: Anyone
 *  6. Klik Deploy → salin URL baru → tempel ke app.js
 * ============================================================
 */

var SHEET_NAME = 'Tugas';

function doGet(e) {
  // Debug: log semua yang diterima
  Logger.log('doGet called');
  Logger.log('e.parameter: ' + JSON.stringify(e.parameter));
  Logger.log('e.queryString: ' + e.queryString);
  Logger.log('e.pathInfo: ' + e.pathInfo);

  var action = '';
  var params = {};

  // Cara 1: e.parameter (cara normal)
  if (e.parameter && e.parameter.action) {
    params = e.parameter;
    action = params.action;
  }
  // Cara 2: parse manual dari e.queryString
  else if (e.queryString) {
    params = parseQS(e.queryString);
    action = params.action || '';
  }

  Logger.log('action: ' + action);
  Logger.log('params: ' + JSON.stringify(params));

  var result;
  try {
    if      (action === 'getAll') result = handleGetAll();
    else if (action === 'add')    result = handleAdd(params);
    else if (action === 'update') result = handleUpdate(params);
    else if (action === 'delete') result = handleDelete(params.id);
    else {
      // Kembalikan debug info supaya kita tahu apa yang diterima
      result = {
        status: 'error',
        message: 'Action tidak dikenal',
        debug: {
          action: action,
          parameter: e.parameter,
          queryString: e.queryString,
          pathInfo: e.pathInfo
        }
      };
    }
  } catch (err) {
    result = { status: 'error', message: err.toString() };
  }

  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  return doGet(e);
}

function parseQS(qs) {
  var params = {};
  if (!qs) return params;
  qs.split('&').forEach(function(pair) {
    var idx = pair.indexOf('=');
    if (idx > 0) {
      var k = decodeURIComponent(pair.substring(0, idx).replace(/\+/g, ' '));
      var v = decodeURIComponent(pair.substring(idx + 1).replace(/\+/g, ' '));
      params[k] = v;
    }
  });
  return params;
}

// ─── GET ALL ─────────────────────────────────────────────────
function handleGetAll() {
  var sheet = getSheet();
  var rows  = sheet.getDataRange().getValues();
  if (rows.length <= 1) return { status: 'success', data: [] };

  var tasks = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r[0] && !r[1]) continue;
    tasks.push({
      id:         String(r[0] || ''),
      nama_tugas: String(r[1] || ''),
      mapel:      String(r[2] || ''),
      deadline:   fmtDate(r[3]),
      deskripsi:  String(r[4] || ''),
      status:     String(r[5] || 'Belum'),
    });
  }
  return { status: 'success', data: tasks };
}

// ─── ADD ─────────────────────────────────────────────────────
function handleAdd(p) {
  if (!p.nama_tugas || !p.mapel || !p.deadline) {
    return { status: 'error', message: 'Data tidak lengkap', received: p };
  }
  var sheet = getSheet();
  var id    = p.id || String(Date.now());
  sheet.appendRow([id, p.nama_tugas, p.mapel, p.deadline, p.deskripsi || '', p.status || 'Belum']);
  return { status: 'success', message: 'Berhasil ditambahkan', id: id };
}

// ─── UPDATE ──────────────────────────────────────────────────
function handleUpdate(p) {
  if (!p.id) return { status: 'error', message: 'ID tidak ada' };
  var sheet = getSheet();
  var rows  = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(p.id)) {
      sheet.getRange(i + 1, 1, 1, 6).setValues([[
        p.id,
        p.nama_tugas !== undefined ? p.nama_tugas : rows[i][1],
        p.mapel      !== undefined ? p.mapel      : rows[i][2],
        p.deadline   !== undefined ? p.deadline   : rows[i][3],
        p.deskripsi  !== undefined ? p.deskripsi  : rows[i][4],
        p.status     !== undefined ? p.status     : rows[i][5]
      ]]);
      return { status: 'success', message: 'Berhasil diperbarui' };
    }
  }
  return { status: 'error', message: 'ID tidak ditemukan: ' + p.id };
}

// ─── DELETE ──────────────────────────────────────────────────
function handleDelete(id) {
  if (!id) return { status: 'error', message: 'ID tidak ada' };
  var sheet = getSheet();
  var rows  = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(id)) {
      sheet.deleteRow(i + 1);
      return { status: 'success', message: 'Berhasil dihapus' };
    }
  }
  return { status: 'error', message: 'ID tidak ditemukan: ' + id };
}

// ─── UTILS ───────────────────────────────────────────────────
function getSheet() {
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.getRange(1, 1, 1, 6).setValues([['id','nama_tugas','mapel','deadline','deskripsi','status']]);
    sheet.getRange(1, 1, 1, 6).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function fmtDate(v) {
  if (!v) return '';
  if (v instanceof Date) {
    return v.getFullYear() + '-' +
      ('0'+(v.getMonth()+1)).slice(-2) + '-' +
      ('0'+v.getDate()).slice(-2);
  }
  return String(v);
}
