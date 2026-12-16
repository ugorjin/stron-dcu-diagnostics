/**
 * Offline-First Google Sheets (Apps Script Web App) Sync Client
 *
 * Setup:
 *   1. Deploy apps-script/Code.gs as a Google Apps Script Web App (Execute as: Me, Access: Anyone).
 *   2. Paste the Web App URL in Settings inside the app OR set DEFAULT_WEBHOOK_URL below and push.
 *   3. Field devices can also configure automatically via URL parameter: ?webhook=https://script.google.com/...
 */
(function (global) {
  'use strict';

  // Deployed Google Apps Script Web App URL (pre-configured for all field phones & Fleet Dashboard)
  const DEFAULT_WEBHOOK_URL = 'https://script.google.com/macros/s/AKfycbx9WniSi6n5O8LHdzB7ylSK48TVOZUqXp6yLa38fKx2Cw2hEu_cFBaE0H7PjX3SExwwEg/exec';

  const CONFIG_KEY = 'stron_stc18a_sheets_config_v1';
  const QUEUE_KEY = 'stron_stc18a_sync_queue_v1';

  function loadConfig() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}');
    } catch (_) {}

    // Support one-tap ?webhook=... link sharing to technicians
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = params.get('webhook');
      if (fromUrl && /^https:\/\/script\.google\.com\//.test(fromUrl)) {
        saved.webhookUrl = fromUrl.trim();
        localStorage.setItem(CONFIG_KEY, JSON.stringify(saved));
      }
    } catch (_) {}

    return {
      webhookUrl: (saved.webhookUrl || DEFAULT_WEBHOOK_URL || '').trim(),
      autoSync: saved.autoSync !== false
    };
  }

  function saveConfig(cfg) {
    const clean = {
      webhookUrl: String(cfg.webhookUrl || '').trim(),
      autoSync: cfg.autoSync !== false
    };
    localStorage.setItem(CONFIG_KEY, JSON.stringify(clean));
    return clean;
  }

  function loadQueue() {
    try {
      return JSON.parse(localStorage.getItem(QUEUE_KEY) || '{}');
    } catch (_) {
      return {};
    }
  }

  function saveQueue(q) {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  }

  function getQueueCount() {
    return Object.keys(loadQueue()).length;
  }

  /**
   * Build the flat + nested payload sent to Google Sheets Apps Script.
   */
  function buildPayload(session) {
    const diag = global.StronDiag.getFinalDiagnosis(session);
    const parsed = global.StronDiag.parseDcuName(session.setup?.dcuName, session.setup?.imei);
    const comp = session.setup?.moduleType === 'Ethernet'
      ? global.StronDiag.evaluateEthernet(session.eth)
      : global.StronDiag.evaluateCompatibility(session.setup?.moduleType, session.mast || {});

    const gpsDelta = global.StronDiag.haversineMeters(
      session.setup?.lat,
      session.setup?.lng,
      session.setup?.plannedLat,
      session.setup?.plannedLng
    );

    return {
      action: 'upsert_session',
      submittedAt: new Date().toISOString(),
      sessionId: session.id,
      summary: {
        sessionId: session.id,
        submittedAt: new Date().toISOString(),
        dateTime: session.setup?.dateTime || '',
        siteName: session.setup?.siteName || '',
        siteState: session.setup?.siteState || '',
        dcuLabel: session.setup?.dcuLabel || '',
        dcuName: session.setup?.dcuName || '',
        imei: session.setup?.imei || '',
        mountPole: session.setup?.mountPole || '',
        techName: session.setup?.techName || '',
        lat: session.setup?.lat || '',
        lng: session.setup?.lng || '',
        plannedLat: session.setup?.plannedLat ?? '',
        plannedLng: session.setup?.plannedLng ?? '',
        gpsDeltaM: gpsDelta ?? '',
        gridPower: session.setup?.gridPower || '',
        supplyHours: session.setup?.supplyHours || '',
        moduleType: session.setup?.moduleType || '',
        chipText: session.setup?.chipText || '',
        simCarrier: session.setup?.simCarrier || '',
        nameImeiMismatch: parsed.nameImeiMismatch,
        antennaLength: session.mount?.antennaLength || '',
        coaxType: session.mount?.coaxType || '',
        coaxLength: session.mount?.coaxLength || '',
        standoff: !!session.mount?.standoff,
        clearNest: !!session.mount?.clearNest,
        ext4g: !!session.mount?.ext4g,
        mastCarrier: session.mast?.carrier || '',
        mastTech: session.mast?.tech || '',
        mastBands: (session.mast?.bands || []).join(', '),
        rsrp: session.mast?.rsrp ?? '',
        sinr: session.mast?.sinr ?? '',
        bearing: session.mast?.bearing || '',
        dropsTo2g3g: !!session.mast?.dropsTo2g3g,
        backhaulVerdict: comp.verdict || '',
        powerLed: session.wizard?.powerLed || '',
        gprsBox: [
          session.wizard?.modeLed ? `Mode:${session.wizard.modeLed}` : '',
          session.wizard?.gprsBox ? `Net:${session.wizard.gprsBox}` : '',
          session.wizard?.bayRightLed ? `Data:${session.wizard.bayRightLed}` : ''
        ].filter(Boolean).join(' | '),
        onlineLed: session.wizard?.onlineLed || '',
        gprsRx: session.wizard?.gprsRx || '',
        rfLed: session.wizard?.rfLed || '',
        portalOut: session.wizard?.portalOut || '',
        severity: diag.severity,
        headline: diag.headline,
        rootCauses: diag.rootCauses.join(' | '),
        actions: diag.actions.join(' | '),
        pollsTotal: diag.pollStats.total,
        pollsPassed: diag.pollStats.passed,
        reachPct: diag.pollStats.rate ?? '',
        closeReachPct: diag.pollStats.closeRate ?? '',
        avgNoiseDbm: diag.pollStats.avgNoise ?? '',
        avgSnrDb: diag.pollStats.avgSnr ?? '',
        fieldNotes: session.setup?.fieldNotes || ''
      },
      polls: (session.polls || []).map((p) => ({
        sessionId: session.id,
        siteName: session.setup?.siteName || '',
        dcuLabel: session.setup?.dcuLabel || '',
        dcuName: session.setup?.dcuName || '',
        imei: session.setup?.imei || '',
        pollId: p.id,
        time: p.time || '',
        meter: p.meter || '',
        dist: p.dist || '',
        sector: p.sector || '',
        led: p.led || '',
        result: p.result || '',
        noise: p.noise || '',
        peak: p.peak || '',
        snr: p.snr || '',
        notes: p.notes || ''
      })),
      rawSessionJson: JSON.stringify(session)
    };
  }

  async function postToSheets(payload) {
    const cfg = loadConfig();
    if (!cfg.webhookUrl) {
      throw new Error('NO_WEBHOOK');
    }
    // text/plain avoids CORS preflight OPTIONS on Google Apps Script Web Apps
    const resp = await fetch(cfg.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    const text = await resp.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch (_) {
      throw new Error(`Unexpected response (HTTP ${resp.status}): ${text.slice(0, 140)}`);
    }
    if (!resp.ok || json.ok === false) {
      throw new Error(json.error || `HTTP ${resp.status}`);
    }
    return json;
  }

  /**
   * Queue a session and immediately attempt to sync if online & configured.
   */
  async function syncSession(session) {
    const payload = buildPayload(session);
    const cfg = loadConfig();
    const q = loadQueue();

    if (!cfg.webhookUrl) {
      q[session.id] = { payload, queuedAt: new Date().toISOString() };
      saveQueue(q);
      return { status: 'queued_no_webhook', message: 'Saved to local sync queue (configure Google Sheets URL in Settings to upload).' };
    }

    if (!navigator.onLine) {
      q[session.id] = { payload, queuedAt: new Date().toISOString() };
      saveQueue(q);
      return { status: 'queued_offline', message: 'Offline — queued safely and will auto-sync when signal returns.' };
    }

    try {
      const res = await postToSheets(payload);
      delete q[session.id];
      saveQueue(q);
      return { status: 'synced', message: 'Synced to Google Sheets!', response: res };
    } catch (err) {
      q[session.id] = { payload, queuedAt: new Date().toISOString(), lastError: String(err.message || err) };
      saveQueue(q);
      return { status: 'error', message: `Sync failed (kept in queue): ${err.message || err}` };
    }
  }

  async function flushQueue() {
    const cfg = loadConfig();
    if (!cfg.webhookUrl || !navigator.onLine) return { synced: 0, remaining: getQueueCount() };
    const q = loadQueue();
    const ids = Object.keys(q);
    let synced = 0;
    for (const id of ids) {
      try {
        await postToSheets(q[id].payload);
        delete q[id];
        synced++;
      } catch (err) {
        q[id].lastError = String(err.message || err);
      }
    }
    saveQueue(q);
    return { synced, remaining: Object.keys(q).length };
  }

  async function fetchDashboardData() {
    const cfg = loadConfig();
    if (!cfg.webhookUrl) {
      return { configured: false, sessions: [], polls: [] };
    }
    const sep = cfg.webhookUrl.includes('?') ? '&' : '?';
    const resp = await fetch(`${cfg.webhookUrl}${sep}action=dashboard&_t=${Date.now()}`);
    const text = await resp.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch (_) {
      throw new Error(`Invalid JSON from Sheets endpoint: ${text.slice(0, 140)}`);
    }
    if (!resp.ok || json.ok === false) {
      throw new Error(json.error || `HTTP ${resp.status}`);
    }
    return {
      configured: true,
      sessions: Array.isArray(json.sessions) ? json.sessions : [],
      polls: Array.isArray(json.polls) ? json.polls : [],
      updatedAt: json.updatedAt || new Date().toISOString()
    };
  }

  global.SheetsSync = {
    DEFAULT_WEBHOOK_URL,
    loadConfig,
    saveConfig,
    loadQueue,
    getQueueCount,
    buildPayload,
    syncSession,
    flushQueue,
    fetchDashboardData
  };
})(window);
