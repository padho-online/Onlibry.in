/**
 * ExamBulkX V1.0 — Google Apps Script Bridge & Spreadsheet Initializer
 * Independent spreadsheet for ExamEngineX bulk metadata management.
 *
 * Security:
 * - Set Script Property `BULK_SECRET` in Project Settings -> Script Properties.
 * - Never store secrets or API keys inside spreadsheet cells.
 * - Deploy as Web App (Execute as: Me, Who has access: Anyone) and paste URL in Admin -> ExamEngineX -> Bulk Metadata.
 */

var SHEET_NAMES = {
  CATALOG: 'Catalog',
  EDITOR: 'Editor',
  TAXONOMY: 'Taxonomy',
  SETTINGS: 'Settings',
  LOGS: 'Sync Logs',
  ERRORS: 'Errors',
  TRASH: 'Trash',
  BACKUP: 'Backup',
};

var CATALOG_COLUMNS = [
  'paperId', 'identityKind', 'slug', 'title', 'description', 'kind',
  'category', 'subCategory', 'tags', 'subject', 'university', 'course',
  'examination', 'academicYear', 'examYear', 'semester', 'language', 'difficulty',
  'durationMinutes', 'positiveMark', 'negativeMark', 'price', 'discountPrice',
  'free', 'visibility', 'status', 'featured', 'thumbnail',
  'seoTitle', 'seoDescription', 'seoKeywords', 'passingPercent', 'instructions',
  'questionCount', 'sectionCount', 'totalMarks', 'versionId', 'createdAt', 'updatedAt'
];

var EDITOR_COLUMNS = ['operation', 'clearField', 'confirmDelete'].concat(CATALOG_COLUMNS);
var READ_ONLY_COLUMNS = ['paperId', 'identityKind', 'slug', 'questionCount', 'sectionCount', 'totalMarks', 'versionId', 'createdAt', 'updatedAt'];
var OPERATIONS = [
  'UPDATE', 'ADD_TAGS', 'REMOVE_TAGS', 'REPLACE_TAGS', 'CLEAR_FIELD',
  'PUBLISH', 'UNPUBLISH', 'SHOW', 'HIDE', 'MAKE_FREE', 'MAKE_PREMIUM',
  'ARCHIVE', 'RESTORE', 'DELETE'
];

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('ExamBulkX V1.0')
    .addItem('Initialize / Repair Sheets', 'setupExamBulkXSheets')
    .addItem('Apply Taxonomy Dropdowns', 'applyTaxonomyValidations')
    .addToUi();
}

function safeCell(val) {
  if (val === null || val === undefined) return '';
  var s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) return "'" + s;
  return s;
}

function getOrCreateSheet(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (headers && headers.length) {
    var current = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
    var needsHeader = headers.some(function(h, i) { return current[i] !== h; });
    if (needsHeader) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    }
    sheet.setFrozenRows(1);
    var headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
    if (!sheet.getFilter()) {
      sheet.getRange(1, 1, Math.max(2, sheet.getMaxRows()), headers.length).createFilter();
    }
  }
  return sheet;
}

function setupExamBulkXSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var catalog = getOrCreateSheet(ss, SHEET_NAMES.CATALOG, CATALOG_COLUMNS);
  var editor = getOrCreateSheet(ss, SHEET_NAMES.EDITOR, EDITOR_COLUMNS);
  getOrCreateSheet(ss, SHEET_NAMES.TAXONOMY, ['field', 'value', 'aliases']);
  var settings = getOrCreateSheet(ss, SHEET_NAMES.SETTINGS, ['key', 'value', 'notes']);
  getOrCreateSheet(ss, SHEET_NAMES.LOGS, ['timestamp', 'jobId', 'paperId', 'operation', 'status', 'message']);
  getOrCreateSheet(ss, SHEET_NAMES.ERRORS, ['timestamp', 'paperId', 'operation', 'error', 'rawRowJson']);
  getOrCreateSheet(ss, SHEET_NAMES.TRASH, CATALOG_COLUMNS);
  getOrCreateSheet(ss, SHEET_NAMES.BACKUP, ['timestamp', 'jobId', 'paperId', 'versionId', 'snapshotJson']);

  if (settings.getLastRow() < 2) {
    settings.getRange(2, 1, 3, 3).setValues([
      ['engine', 'ExamBulkX V1.0', 'Independent ExamEngineX bulk metadata sheet'],
      ['autoImport', 'false', 'Always keep false; use manual Preview -> Confirm -> Apply'],
      ['clearToken', '__CLEAR__', 'Put __CLEAR__ in a cell or use CLEAR_FIELD operation'],
    ]);
  }

  // Dropdown validation for Editor operation column
  var opRule = SpreadsheetApp.newDataValidation().requireValueInList(OPERATIONS, true).setAllowInvalid(false).build();
  editor.getRange(2, 1, 500, 1).setDataValidation(opRule);

  // Protect read-only columns in Catalog (data rows only; keep row 1 header dark)
  READ_ONLY_COLUMNS.forEach(function(colName) {
    var idx = CATALOG_COLUMNS.indexOf(colName);
    if (idx >= 0 && catalog.getMaxRows() > 1) {
      var colRange = catalog.getRange(2, idx + 1, catalog.getMaxRows() - 1, 1);
      colRange.setBackground('#f8fafc');
    }
  });

  // Conditional formatting for status column in Catalog
  var statusCol = CATALOG_COLUMNS.indexOf('status') + 1;
  if (statusCol > 0) {
    var statusRange = catalog.getRange(2, statusCol, 500, 1);
    var rules = [
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('published').setBackground('#dcfce7').setFontColor('#166534').setRanges([statusRange]).build(),
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('draft').setBackground('#fef9c3').setFontColor('#854d0e').setRanges([statusRange]).build(),
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('archived').setBackground('#fee2e2').setFontColor('#991b1b').setRanges([statusRange]).build(),
    ];
    catalog.setConditionalFormatRules(rules);
  }

  applyTaxonomyValidations();
}

function applyTaxonomyValidations() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var taxSheet = ss.getSheetByName(SHEET_NAMES.TAXONOMY);
  var editor = ss.getSheetByName(SHEET_NAMES.EDITOR);
  if (!taxSheet || !editor || taxSheet.getLastRow() < 2) return;

  var rows = taxSheet.getRange(2, 1, taxSheet.getLastRow() - 1, 2).getValues();
  var byField = {};
  rows.forEach(function(r) {
    var f = String(r[0] || '').trim();
    var v = String(r[1] || '').trim();
    if (!f || !v) return;
    if (!byField[f]) byField[f] = [];
    if (byField[f].indexOf(v) === -1) byField[f].push(v);
  });

  Object.keys(byField).forEach(function(field) {
    var colIdx = EDITOR_COLUMNS.indexOf(field) + 1;
    if (colIdx > 0 && byField[field].length > 0) {
      var rule = SpreadsheetApp.newDataValidation().requireValueInList(byField[field], true).setAllowInvalid(true).build();
      editor.getRange(2, colIdx, 500, 1).setDataValidation(rule);
    }
  });
}

function verifySecret(payload) {
  var expected = PropertiesService.getScriptProperties().getProperty('BULK_SECRET') || '';
  if (!expected) return true;
  return payload && payload.secret === expected;
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, engine: 'ExamBulkX', version: '1.0' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!verifySecret(payload)) {
      return ContentService.createTextOutput(JSON.stringify({ success: false, error: 'Unauthorized Apps Script secret' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var action = payload.action || 'ping';

    if (action === 'ping') {
      setupExamBulkXSheets();
      return jsonOut({ success: true, engine: 'ExamBulkX', spreadsheetName: ss.getName(), url: ss.getUrl() });
    }

    if (action === 'exportCatalog') {
      setupExamBulkXSheets();
      var rows = payload.rows || [];
      var catalog = ss.getSheetByName(SHEET_NAMES.CATALOG);
      var trash = ss.getSheetByName(SHEET_NAMES.TRASH);
      if (catalog.getLastRow() > 1) catalog.getRange(2, 1, catalog.getLastRow() - 1, CATALOG_COLUMNS.length).clearContent();
      if (trash.getLastRow() > 1) trash.getRange(2, 1, trash.getLastRow() - 1, CATALOG_COLUMNS.length).clearContent();

      var activeRows = [];
      var trashRows = [];
      rows.forEach(function(item) {
        var line = CATALOG_COLUMNS.map(function(c) {
          var v = item[c];
          return safeCell(Array.isArray(v) ? v.join(', ') : v);
        });
        if (String(item.status) === 'archived') trashRows.push(line);
        else activeRows.push(line);
      });
      if (activeRows.length) catalog.getRange(2, 1, activeRows.length, CATALOG_COLUMNS.length).setValues(activeRows);
      if (trashRows.length) trash.getRange(2, 1, trashRows.length, CATALOG_COLUMNS.length).setValues(trashRows);

      // Update Taxonomy sheet if supplied
      if (payload.taxonomy) {
        var taxSheet = ss.getSheetByName(SHEET_NAMES.TAXONOMY);
        if (taxSheet.getLastRow() > 1) taxSheet.getRange(2, 1, taxSheet.getLastRow() - 1, 3).clearContent();
        var taxRows = [];
        Object.keys(payload.taxonomy).forEach(function(field) {
          (payload.taxonomy[field] || []).forEach(function(entry) {
            taxRows.push([safeCell(field), safeCell(entry.value), safeCell((entry.aliases || []).join(', '))]);
          });
        });
        if (taxRows.length) taxSheet.getRange(2, 1, taxRows.length, 3).setValues(taxRows);
        applyTaxonomyValidations();
      }
      return jsonOut({ success: true, exported: activeRows.length, archived: trashRows.length });
    }

    if (action === 'readEditor') {
      var editor = ss.getSheetByName(SHEET_NAMES.EDITOR);
      if (!editor || editor.getLastRow() < 2) return jsonOut({ success: true, rows: [] });
      var values = editor.getRange(2, 1, editor.getLastRow() - 1, EDITOR_COLUMNS.length).getValues();
      var out = [];
      values.forEach(function(vals, idx) {
        var obj = { _sheetRow: idx + 2 };
        var hasContent = false;
        EDITOR_COLUMNS.forEach(function(col, cIdx) {
          var v = vals[cIdx];
          if (v !== '' && v !== null && v !== undefined) hasContent = true;
          obj[col] = v;
        });
        if (hasContent) out.push(obj);
      });
      return jsonOut({ success: true, rows: out });
    }

    if (action === 'acknowledgeEditor') {
      var editorSheet = ss.getSheetByName(SHEET_NAMES.EDITOR);
      var logsSheet = ss.getSheetByName(SHEET_NAMES.LOGS);
      var errSheet = ss.getSheetByName(SHEET_NAMES.ERRORS);
      var succeededRows = (payload.succeededSheetRows || []).slice().sort(function(a, b) { return b - a; });
      succeededRows.forEach(function(rowNum) {
        if (rowNum >= 2 && rowNum <= editorSheet.getLastRow()) {
          editorSheet.deleteRow(rowNum);
        }
      });
      var nowStr = new Date().toISOString();
      var logEntries = (payload.logs || []).map(function(l) {
        return [nowStr, safeCell(l.jobId), safeCell(l.paperId), safeCell(l.operation), safeCell(l.status), safeCell(l.message || '')];
      });
      if (logEntries.length && logsSheet) {
        logsSheet.getRange(logsSheet.getLastRow() + 1, 1, logEntries.length, 6).setValues(logEntries);
      }
      var errEntries = (payload.errors || []).map(function(er) {
        return [nowStr, safeCell(er.paperId), safeCell(er.operation), safeCell(er.error), safeCell(JSON.stringify(er.row || {}))];
      });
      if (errEntries.length && errSheet) {
        errSheet.getRange(errSheet.getLastRow() + 1, 1, errEntries.length, 5).setValues(errEntries);
      }
      return jsonOut({ success: true, cleared: succeededRows.length });
    }

    return jsonOut({ success: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOut({ success: false, error: err.message });
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
