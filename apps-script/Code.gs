/**
 * STRON STC18-A Field Diagnostics — Google Sheets Web App Backend
 *
 * Setup (takes ~2 minutes):
 *   1. Create a new Google Sheet (e.g. "STRON DCU Field Diagnostics").
 *   2. Go to Extensions -> Apps Script, delete any starter code, and paste this entire file.
 *   3. Click Deploy -> New deployment -> Type: Web app
 *        - Execute as: Me
 *        - Who has access: Anyone
 *   4. Authorize & copy the Web App URL (ending in /exec).
 *   5. Paste that URL into Sheet Settings in the Field Tool (or DEFAULT_WEBHOOK_URL in js/sheets-sync.js).
 */

const SESSIONS_SHEET = 'Sessions';
const POLLS_SHEET = 'Polls';

const SESSION_HEADERS = [
  'sessionId', 'submittedAt', 'dateTime', 'siteName', 'siteState', 'dcuLabel',
  'dcuName', 'imei', 'mountPole', 'techName', 'lat', 'lng', 'plannedLat',
  'plannedLng', 'gpsDeltaM', 'gridPower', 'supplyHours', 'moduleType',
  'chipText', 'simCarrier', 'nameImeiMismatch', 'antennaLength', 'coaxType',
  'coaxLength', 'standoff', 'clearNest', 'ext4g', 'mastCarrier', 'mastTech',
  'mastBands', 'rsrp', 'sinr', 'bearing', 'dropsTo2g3g', 'backhaulVerdict',
  'powerLed', 'gprsBox', 'onlineLed', 'gprsRx', 'rfLed', 'portalOut',
  'severity', 'headline', 'rootCauses', 'actions', 'pollsTotal', 'pollsPassed',
  'reachPct', 'closeReachPct', 'avgNoiseDbm', 'avgSnrDb', 'fieldNotes'
];

const POLL_HEADERS = [
  'sessionId', 'siteName', 'dcuLabel', 'dcuName', 'imei', 'pollId', 'time',
  'meter', 'dist', 'sector', 'led', 'result', 'noise', 'peak', 'snr', 'notes'
];

function getOrInitSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'dashboard';
    if (action === 'ping') {
      return jsonOut_({ ok: true, service: 'stron-dcu-diagnostics', time: new Date().toISOString() });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sSheet = getOrInitSheet_(ss, SESSIONS_SHEET, SESSION_HEADERS);
    const pSheet = getOrInitSheet_(ss, POLLS_SHEET, POLL_HEADERS);

    const sessions = sheetToObjects_(sSheet);
    const polls = sheetToObjects_(pSheet);

    return jsonOut_({
      ok: true,
      updatedAt: new Date().toISOString(),
      sessions: sessions,
      polls: polls
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const raw = (e && e.postData && e.postData.contents) || '{}';
    const payload = JSON.parse(raw);

    if (payload.action !== 'upsert_session' || !payload.summary || !payload.sessionId) {
      return jsonOut_({ ok: false, error: 'Invalid payload: expected action=upsert_session' });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sSheet = getOrInitSheet_(ss, SESSIONS_SHEET, SESSION_HEADERS);
    const pSheet = getOrInitSheet_(ss, POLLS_SHEET, POLL_HEADERS);

    // 1. Upsert session row by sessionId (column A)
    const summary = payload.summary;
    const rowValues = SESSION_HEADERS.map(function (h) {
      const v = summary[h];
      return v === null || v === undefined ? '' : v;
    });

    const lastRow = sSheet.getLastRow();
    let existingRowIdx = -1;
    if (lastRow > 1) {
      const ids = sSheet.getRange(2, 1, lastRow - 1, 1).getValues();
      for (let i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === String(payload.sessionId)) {
          existingRowIdx = i + 2;
          break;
        }
      }
    }

    if (existingRowIdx > 0) {
      sSheet.getRange(existingRowIdx, 1, 1, rowValues.length).setValues([rowValues]);
    } else {
      sSheet.appendRow(rowValues);
    }

    // 2. Replace poll rows for this sessionId
    const pLast = pSheet.getLastRow();
    if (pLast > 1) {
      const pIds = pSheet.getRange(2, 1, pLast - 1, 1).getValues();
      for (let i = pIds.length - 1; i >= 0; i--) {
        if (String(pIds[i][0]) === String(payload.sessionId)) {
          pSheet.deleteRow(i + 2);
        }
      }
    }

    const polls = Array.isArray(payload.polls) ? payload.polls : [];
    if (polls.length > 0) {
      const pollRows = polls.map(function (p) {
        return POLL_HEADERS.map(function (h) {
          const v = p[h];
          return v === null || v === undefined ? '' : v;
        });
      });
      pSheet.getRange(pSheet.getLastRow() + 1, 1, pollRows.length, POLL_HEADERS.length).setValues(pollRows);
    }

    return jsonOut_({
      ok: true,
      sessionId: payload.sessionId,
      upserted: existingRowIdx > 0 ? 'updated' : 'inserted',
      pollsSaved: polls.length,
      time: new Date().toISOString()
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

function sheetToObjects_(sheet) {
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol === 0) return [];
  const data = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = data[0];
  const out = [];
  for (let r = 1; r < data.length; r++) {
    if (!data[r][0]) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      const val = data[r][c];
      obj[headers[c]] = val instanceof Date ? val.toISOString() : val;
    }
    out.push(obj);
  }
  return out;
}
