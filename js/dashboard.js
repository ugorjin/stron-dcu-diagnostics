/**
 * STRON DCU Fleet Diagnostics Dashboard Controller
 * Merges:
 *   1. Remote Google Sheets submissions (via SheetsSync.fetchDashboardData)
 *   2. Local browser diagnostic sessions (localStorage stron_stc18a_offline_v2)
 *   3. Imported JSON field report files
 *   4. Fleet DCU Catalog baseline (window.DCU_CATALOG)
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'stron_stc18a_offline_v2';
  const CATALOG = window.DCU_CATALOG || { sites: [] };
  const Diag = window.StronDiag;
  const Sync = window.SheetsSync;
  const $ = (id) => document.getElementById(id);

  let remoteSessions = [];
  let remotePolls = [];
  let importedSessions = [];
  let importedPolls = [];
  let sheetConfigured = false;
  let lastFetchAt = '';

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function allCatalogDcus() {
    const out = [];
    (CATALOG.sites || []).forEach((s) => {
      (s.dcus || []).forEach((d) => out.push({ ...d, siteState: s.state || '' }));
    });
    return out;
  }

  function loadLocalSessions() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      const list = Array.isArray(raw.sessions) ? raw.sessions : [];
      const sessions = [];
      const polls = [];
      list.forEach((s) => {
        if (!s.setup?.siteName && !s.setup?.dcuName && !s.setup?.imei && !(s.polls && s.polls.length)) return;
        const p = Sync.buildPayload(s);
        sessions.push({ ...p.summary, _source: s.syncState === 'synced' ? 'local-synced' : 'local' });
        p.polls.forEach((pl) => polls.push({ ...pl, _source: 'local' }));
      });
      return { sessions, polls };
    } catch (_) {
      return { sessions: [], polls: [] };
    }
  }

  function getMergedData() {
    const local = loadLocalSessions();
    const byId = new Map();

    // Order of precedence: remote Sheets > imported > local
    local.sessions.forEach((s) => byId.set(s.sessionId, s));
    importedSessions.forEach((s) => byId.set(s.sessionId, { ...s, _source: 'imported' }));
    remoteSessions.forEach((s) => byId.set(s.sessionId, { ...s, _source: 'sheets' }));

    const sessions = [...byId.values()].sort((a, b) =>
      String(b.dateTime || b.submittedAt || '').localeCompare(String(a.dateTime || a.submittedAt || ''))
    );

    const pollMap = new Map();
    const addPoll = (p) => {
      const k = `${p.sessionId}_${p.pollId || p.meter}_${p.time}`;
      pollMap.set(k, p);
    };
    local.polls.forEach(addPoll);
    importedPolls.forEach(addPoll);
    remotePolls.forEach(addPoll);

    return { sessions, polls: [...pollMap.values()] };
  }

  function populateSiteFilter() {
    const sel = $('filterSite');
    const names = new Set((CATALOG.sites || []).map((s) => s.name));
    getMergedData().sessions.forEach((s) => {
      if (s.siteName) names.add(s.siteName);
    });
    const prev = sel.value || 'ALL';
    sel.innerHTML =
      '<option value="ALL">All Sites (' + names.size + ')</option>' +
      [...names]
        .sort()
        .map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`)
        .join('');
    sel.value = [...names].includes(prev) ? prev : 'ALL';
  }

  function normalizeImei(v) {
    return Diag.digitsOnly(v).replace(/^0+/, '');
  }

  function matchSessionToDcu(dcu, sessions) {
    const targetImei = normalizeImei(dcu.imei || dcu.concNo);
    return (
      sessions.find((s) => {
        const sImei = normalizeImei(s.imei);
        if (targetImei && sImei && targetImei === sImei) return true;
        if (s.siteName === dcu.siteName && (s.dcuLabel === dcu.label || s.dcuName === dcu.portalName)) return true;
        return false;
      }) || null
    );
  }

  function renderPolarSvg(polls) {
    const sectors = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const cx = 92, cy = 92, maxR = 66;
    const rings = [0.33, 0.66, 1.0];

    const stats = sectors.map((sec) => {
      const sub = polls.filter((p) => p.sector === sec);
      const ok = sub.filter((p) => Diag.isPollReached(p.result)).length;
      const pct = sub.length ? ok / sub.length : 0;
      return { sec, total: sub.length, ok, pct };
    });

    const pts = stats
      .map((st, i) => {
        const ang = ((i * 45 - 90) * Math.PI) / 180;
        const r = st.total > 0 ? Math.max(8, st.pct * maxR) : 4;
        return `${(cx + r * Math.cos(ang)).toFixed(1)},${(cy + r * Math.sin(ang)).toFixed(1)}`;
      })
      .join(' ');

    const axes = sectors
      .map((sec, i) => {
        const ang = ((i * 45 - 90) * Math.PI) / 180;
        const x2 = cx + maxR * Math.cos(ang);
        const y2 = cy + maxR * Math.sin(ang);
        const lx = cx + (maxR + 14) * Math.cos(ang);
        const ly = cy + (maxR + 14) * Math.sin(ang) + 3;
        return `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#cbd5e1" stroke-width="1"/>
                <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#475569">${sec}</text>`;
      })
      .join('');

    const dots = stats
      .map((st, i) => {
        if (!st.total) return '';
        const ang = ((i * 45 - 90) * Math.PI) / 180;
        const r = Math.max(8, st.pct * maxR);
        const x = cx + r * Math.cos(ang);
        const y = cy + r * Math.sin(ang);
        const fill = st.pct >= 0.75 ? '#0e7c55' : st.pct >= 0.45 ? '#b45d00' : '#be1e2d';
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="${fill}" stroke="#fff" stroke-width="1.5"><title>${st.sec}: ${st.ok}/${st.total} (${Math.round(st.pct * 100)}%)</title></circle>`;
      })
      .join('');

    return `<svg width="184" height="184" viewBox="0 0 184 184" role="img" aria-label="8-sector 433 MHz reach polar chart">
      ${rings.map((r) => `<circle cx="${cx}" cy="${cy}" r="${(maxR * r).toFixed(1)}" fill="none" stroke="#dbe3ec" stroke-width="1" stroke-dasharray="3,2"/>`).join('')}
      ${axes}
      ${polls.length ? `<polygon points="${pts}" fill="rgba(11, 87, 183, 0.2)" stroke="#0b57b7" stroke-width="2"/>` : ''}
      ${dots}
      ${!polls.length ? `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="10" fill="#64748b">No polls yet</text>` : ''}
    </svg>`;
  }

  function renderDashboard() {
    const { sessions, polls } = getMergedData();
    const fSite = $('filterSite').value || 'ALL';
    const fSev = $('filterSeverity').value || 'ALL';
    const fMod = $('filterModule').value || 'ALL';
    const q = ($('filterSearch').value || '').trim().toLowerCase();

    // Filter sessions
    const filteredSessions = sessions.filter((s) => {
      if (fSite !== 'ALL' && s.siteName !== fSite) return false;
      if (fSev !== 'ALL' && fSev !== 'unvisited' && s.severity !== fSev) return false;
      if (fMod !== 'ALL' && s.moduleType !== fMod) return false;
      if (q) {
        const hay = `${s.siteName} ${s.dcuLabel} ${s.dcuName} ${s.imei} ${s.mountPole} ${s.techName} ${s.headline}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const filteredSessionIds = new Set(filteredSessions.map((s) => s.sessionId));
    const filteredPolls = polls.filter((p) => {
      if (fSite !== 'ALL' && p.siteName !== fSite) return false;
      if (filteredSessionIds.size && (fSev !== 'ALL' || fMod !== 'ALL' || q)) {
        return filteredSessionIds.has(p.sessionId);
      }
      return true;
    });

    // Build Fleet Matrix rows (Catalog DCUs enriched with latest matching visit)
    const fleetRows = allCatalogDcus()
      .map((dcu) => {
        const latest = matchSessionToDcu(dcu, sessions);
        const parsed = Diag.parseDcuName(dcu.portalName, dcu.concNo || dcu.imei, dcu);
        const effectiveModule = latest?.moduleType || parsed.inferredModule;
        const effectiveSeverity = latest?.severity || 'unvisited';
        return { dcu, latest, parsed, effectiveModule, effectiveSeverity };
      })
      .filter((row) => {
        if (fSite !== 'ALL' && row.dcu.siteName !== fSite) return false;
        if (fSev !== 'ALL' && row.effectiveSeverity !== fSev) return false;
        if (fMod !== 'ALL' && row.effectiveModule !== fMod) return false;
        if (q) {
          const hay = `${row.dcu.siteName} ${row.dcu.label} ${row.dcu.portalName} ${row.dcu.concNo} ${row.dcu.mountPole} ${row.latest?.techName || ''} ${row.latest?.headline || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    // KPIs
    $('kpiTotalDcus').textContent = fleetRows.length;
    const liveOnlineCount = fleetRows.filter((r) => r.dcu.stronOnline === true).length;
    const relayingCount = fleetRows.filter((r) => r.dcu.latestOutcome === 'ANSWERED').length;
    $('kpiFleetSub').textContent = `${liveOnlineCount} portal online · ${relayingCount} relaying`;

    const visitedDcus = fleetRows.filter((r) => !!r.latest).length;
    $('kpiVisits').textContent = filteredSessions.length;
    $('kpiVisitsSub').textContent = `${visitedDcus}/${fleetRows.length} catalog DCUs visited`;

    const critVisits = filteredSessions.filter((s) => s.severity === 'fail').length;
    const mismatchCount = fleetRows.filter((r) => r.parsed.nameImeiMismatch).length;
    const onlineNoAns = fleetRows.filter((r) => r.dcu.stronOnline && r.dcu.latestOutcome === 'NO_ANSWER').length;
    $('kpiCritical').textContent = critVisits + mismatchCount + onlineNoAns;
    $('kpiCriticalSub').textContent = `${critVisits} visit faults · ${onlineNoAns} online-no-ans · ${mismatchCount} IMEI mismatch`;

    const totalP = filteredPolls.length;
    const okP = filteredPolls.filter((p) => Diag.isPollReached(p.result)).length;
    const closeP = filteredPolls.filter((p) => p.dist === '0-100m');
    const closeOk = closeP.filter((p) => Diag.isPollReached(p.result)).length;
    $('kpiReach').textContent = totalP ? `${Math.round((okP / totalP) * 100)}%` : '—';
    $('kpiReachSub').textContent = totalP
      ? `${okP}/${totalP} RF reached` + (closeP.length ? ` · 0–100m: ${Math.round((closeOk / closeP.length) * 100)}%` : '')
      : 'No meter polls logged yet';

    const noises = filteredPolls.map((p) => parseFloat(p.noise)).filter(Number.isFinite);
    const snrs = filteredPolls.map((p) => parseFloat(p.snr)).filter(Number.isFinite);
    if (noises.length || snrs.length) {
      const avgN = noises.length ? (noises.reduce((a, b) => a + b, 0) / noises.length).toFixed(1) : '—';
      const avgS = snrs.length ? (snrs.reduce((a, b) => a + b, 0) / snrs.length).toFixed(1) : '—';
      $('kpiRf').textContent = `${avgN} dBm`;
      $('kpiRfSub').textContent = `Avg SNR: ${avgS} dB (${noises.length} readings)`;
    } else {
      $('kpiRf').textContent = '—';
      $('kpiRfSub').textContent = 'No TinySA/SDR logs yet';
    }

    // Site Breakdown Table
    const sitesToShow = fSite === 'ALL' ? CATALOG.sites : CATALOG.sites.filter((s) => s.name === fSite);
    $('siteBreakdownBox').innerHTML = `
      <table>
        <thead>
          <tr><th>Site</th><th>DCUs</th><th>Portal Online</th><th>Diagnosed</th><th>Faults / Flags</th></tr>
        </thead>
        <tbody>
          ${sitesToShow
            .map((site) => {
              const dcus = site.dcus || [];
              const on = dcus.filter((d) => d.stronOnline === true).length;
              const rel = dcus.filter((d) => d.latestOutcome === 'ANSWERED').length;
              const diagCount = dcus.filter((d) => !!matchSessionToDcu(d, sessions)).length;
              const faults = dcus.filter((d) => {
                const m = matchSessionToDcu(d, sessions);
                const p = Diag.parseDcuName(d.portalName, d.concNo, d);
                return m?.severity === 'fail' || p.nameImeiMismatch || (d.stronOnline && d.latestOutcome === 'NO_ANSWER');
              }).length;
              return `<tr>
                <td><strong>${escapeHtml(site.name)}</strong> <span style="font-size:11px;color:var(--ink-muted);">${escapeHtml(site.state || '')}</span></td>
                <td class="mono">${dcus.length}</td>
                <td>${site.source === 'planned' ? '<span class="badge badge-neutral">Planned</span>' : `<span class="mono">${on}/${dcus.length}</span> <span style="font-size:11px;color:var(--ink-muted);">(${rel} relay)</span>`}</td>
                <td><span class="badge ${diagCount === dcus.length && dcus.length ? 'badge-pass' : diagCount ? 'badge-info' : 'badge-neutral'}">${diagCount}/${dcus.length}</span></td>
                <td>${faults ? `<span class="badge badge-fail">${faults} flag${faults === 1 ? '' : 's'}</span>` : '<span class="badge badge-pass">Clean</span>'}</td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>`;

    // Polar chart & distance bars
    $('polarChartBox').innerHTML = renderPolarSvg(filteredPolls);
    const distBands = ['0-100m', '100-200m', '200-300m', '300m+'];
    $('dashDistanceBars').innerHTML = distBands
      .map((b) => {
        const sub = filteredPolls.filter((p) => p.dist === b);
        const ok = sub.filter((p) => Diag.isPollReached(p.result)).length;
        const pct = sub.length ? Math.round((ok / sub.length) * 100) : 0;
        const cls = !sub.length ? '' : pct >= 75 ? '' : pct >= 45 ? 'warn' : 'fail';
        return `<div class="reach-item" style="padding:8px 10px;">
          <div class="reach-top"><span>${b}</span><span class="mono">${sub.length ? `${ok}/${sub.length} (${pct}%)` : '—'}</span></div>
          <div class="bar-track"><div class="bar-fill ${cls}" style="width:${pct}%;"></div></div>
        </div>`;
      })
      .join('');

    // Fleet DCU Matrix Table
    $('matrixCountBadge').textContent = `${fleetRows.length} DCUs`;
    const mBody = $('fleetMatrixBody');
    if (!fleetRows.length) {
      mBody.innerHTML = '<tr><td colspan="8" class="empty-state">No DCUs match the active filters.</td></tr>';
    } else {
      mBody.innerHTML = fleetRows
        .map(({ dcu, latest, parsed, effectiveModule }) => {
          const portalBadge =
            dcu.source === 'planned'
              ? '<span class="badge badge-neutral">Planned</span>'
              : dcu.stronOnline
              ? dcu.latestOutcome === 'ANSWERED'
                ? '<span class="badge badge-pass">Online · Relaying</span>'
                : '<span class="badge badge-fail">Online · No Answer</span>'
              : '<span class="badge badge-fail">Offline</span>';

          const mismatchHtml = parsed.nameImeiMismatch
            ? '<div><span class="badge badge-warn" style="margin-top:3px;">IMEI Mismatch</span></div>'
            : '';

          const diagHtml = latest
            ? `<span class="badge badge-${latest.severity}">${escapeHtml(latest.severity.toUpperCase())}</span>
               <div style="font-size:11.5px;margin-top:3px;">${escapeHtml(latest.headline || '—')}</div>
               <div style="font-size:10.5px;color:var(--ink-muted);">${escapeHtml(latest.techName || 'Tech')} · ${escapeHtml((latest.dateTime || '').replace('T', ' '))}</div>`
            : '<span class="badge badge-neutral">Not Visited</span>';

          const reachGps = latest
            ? `<div class="mono" style="font-size:11.5px;">Reach: ${latest.reachPct !== '' ? latest.reachPct + '%' : '—'}</div>
               <div class="mono" style="font-size:11px;color:var(--ink-muted);">GPS &Delta;: ${latest.gpsDeltaM !== '' ? latest.gpsDeltaM + ' m' : '—'}</div>`
            : `<div class="mono" style="font-size:11px;color:var(--ink-muted);">P90: ${dcu.plannedP90m ? dcu.plannedP90m + ' m' : '—'}</div>`;

          const actionBtn = latest
            ? `<button type="button" class="btn btn-sm" data-inspect-session="${escapeHtml(latest.sessionId)}">Inspect</button>`
            : `<a href="./index.html" class="btn btn-sm">Diagnose</a>`;

          return `<tr>
            <td><strong>${escapeHtml(dcu.label)}</strong><div style="font-size:11px;color:var(--ink-muted);">${escapeHtml(dcu.siteState)}</div></td>
            <td class="mono" style="font-size:12px;"><strong>${escapeHtml(dcu.portalName)}</strong><div style="font-size:11px;color:var(--ink-muted);">${escapeHtml(dcu.concNo || '—')}</div>${mismatchHtml}</td>
            <td class="mono" style="font-size:12px;">${escapeHtml(dcu.mountPole || '—')}<div style="font-size:11px;color:var(--ink-muted);">${dcu.boundMeters || 0} bound</div></td>
            <td><span class="badge ${effectiveModule === 'EC600U-EU' || effectiveModule === 'Ethernet' ? 'badge-pass' : effectiveModule === 'EC600M-EU' ? 'badge-fail' : 'badge-warn'}">${escapeHtml(effectiveModule)}</span></td>
            <td>${portalBadge}</td>
            <td style="max-width:260px;">${diagHtml}</td>
            <td>${reachGps}</td>
            <td>${actionBtn}</td>
          </tr>`;
        })
        .join('');
    }

    // Submitted Sessions Log Table
    $('sessionsCountBadge').textContent = `${filteredSessions.length} visits`;
    const sBody = $('sessionsLogBody');
    if (!filteredSessions.length) {
      sBody.innerHTML =
        '<tr><td colspan="7" class="empty-state">No field diagnostic visits yet. Complete a visit in the Field Tool and click <strong>Sync Sheet</strong> (or import JSON files).</td></tr>';
    } else {
      sBody.innerHTML = filteredSessions
        .map((s) => {
          const srcBadge =
            s._source === 'sheets'
              ? '<span class="badge badge-pass">Sheets</span>'
              : s._source === 'imported'
              ? '<span class="badge badge-info">JSON</span>'
              : '<span class="badge badge-warn">Local</span>';
          const bh =
            s.moduleType === 'Ethernet'
              ? 'Ethernet / Starlink'
              : `${s.mastCarrier || '—'} ${s.mastTech || ''} (${s.rsrp !== '' ? s.rsrp + ' dBm' : '—'})`;
          return `<tr style="cursor:pointer;" data-inspect-session="${escapeHtml(s.sessionId)}">
            <td class="mono" style="font-size:11.5px;">${escapeHtml((s.dateTime || s.submittedAt || '').replace('T', ' ').slice(0, 16))}<div style="color:var(--ink-muted);font-family:var(--font-sans);">${escapeHtml(s.techName || '—')}</div></td>
            <td><strong>${escapeHtml(s.siteName || '—')}</strong><div class="mono" style="font-size:11.5px;color:var(--ink-muted);">${escapeHtml(s.dcuLabel || s.dcuName || '—')}</div></td>
            <td><div>${escapeHtml(s.gridPower || '—')}</div><div class="mono" style="font-size:11.5px;">${escapeHtml(s.moduleType || '—')}${s.chipText ? ` (${escapeHtml(s.chipText)})` : ''}</div></td>
            <td style="font-size:12px;">${escapeHtml(bh)}</td>
            <td style="max-width:260px;"><span class="badge badge-${s.severity || 'info'}">${escapeHtml((s.severity || 'info').toUpperCase())}</span> <span style="font-size:12px;">${escapeHtml(s.headline || '—')}</span></td>
            <td class="mono">${s.pollsTotal ? `${s.pollsPassed}/${s.pollsTotal} (${s.reachPct}%)` : '0'}</td>
            <td>${srcBadge}</td>
          </tr>`;
        })
        .join('');
    }
  }

  function openSessionDetail(sessionId) {
    const { sessions, polls } = getMergedData();
    const s = sessions.find((x) => x.sessionId === sessionId);
    if (!s) return;
    const sPolls = polls.filter((p) => p.sessionId === sessionId);

    $('detailModalTitle').textContent = `${s.siteName || 'Site'} — ${s.dcuLabel || s.dcuName || 'DCU'}`;
    $('detailModalBody').innerHTML = `
      <div class="alert alert-${s.severity || 'info'}" style="margin-top:0;">
        <div class="alert-title">[${escapeHtml((s.severity || 'info').toUpperCase())}] ${escapeHtml(s.headline || 'Diagnostic Visit')}</div>
        ${s.rootCauses ? `<div style="margin-top:4px;"><strong>Causes:</strong> ${escapeHtml(s.rootCauses)}</div>` : ''}
        ${s.actions ? `<div style="margin-top:4px;"><strong>Actions:</strong> ${escapeHtml(s.actions)}</div>` : ''}
      </div>
      <div class="dcu-intel-grid" style="margin-bottom:14px;">
        <div class="intel-kv"><span class="intel-k">Portal Name</span><span class="intel-v mono">${escapeHtml(s.dcuName || '—')}</span></div>
        <div class="intel-kv"><span class="intel-k">IMEI / Conc</span><span class="intel-v mono">${escapeHtml(s.imei || '—')}</span></div>
        <div class="intel-kv"><span class="intel-k">Mount Pole</span><span class="intel-v mono">${escapeHtml(s.mountPole || '—')}</span></div>
        <div class="intel-kv"><span class="intel-k">Technician</span><span class="intel-v">${escapeHtml(s.techName || '—')}</span></div>
        <div class="intel-kv"><span class="intel-k">Grid Power</span><span class="intel-v">${escapeHtml(s.gridPower || '—')}</span></div>
        <div class="intel-kv"><span class="intel-k">Module / Shield</span><span class="intel-v mono">${escapeHtml(s.moduleType || '—')} ${s.chipText ? `/ ${escapeHtml(s.chipText)}` : ''}</span></div>
        <div class="intel-kv"><span class="intel-k">Actual GPS</span><span class="intel-v mono">${s.lat && s.lng ? `${escapeHtml(s.lat)}, ${escapeHtml(s.lng)}` : '—'}</span></div>
        <div class="intel-kv"><span class="intel-k">GPS Delta</span><span class="intel-v mono">${s.gpsDeltaM !== '' ? `${escapeHtml(s.gpsDeltaM)} m` : '—'}</span></div>
        <div class="intel-kv"><span class="intel-k">Mast / RSRP</span><span class="intel-v mono">${escapeHtml(s.mastCarrier || '—')} ${escapeHtml(s.mastTech || '')} ${s.rsrp !== '' ? `${escapeHtml(s.rsrp)} dBm` : ''}</span></div>
        <div class="intel-kv"><span class="intel-k">433 MHz Mount</span><span class="intel-v">${escapeHtml(s.antennaLength || '—')} / ${escapeHtml(s.coaxType || '—')} (Standoff: ${s.standoff ? 'Yes' : 'No'})</span></div>
      </div>
      ${s.fieldNotes ? `<div class="alert alert-info"><strong>Field Notes:</strong> ${escapeHtml(s.fieldNotes)}</div>` : ''}
      <h3 style="font-size:13.5px; margin:12px 0 8px;">Logged Meter Polls (${sPolls.length})</h3>
      ${
        sPolls.length
          ? `<div class="table-wrap"><table>
              <thead><tr><th>Time</th><th>Meter</th><th>Dist/Sec</th><th>LED</th><th>Outcome</th><th>Noise/Peak/SNR</th></tr></thead>
              <tbody>${sPolls
                .map(
                  (p) => `<tr>
                    <td class="mono">${escapeHtml(p.time)}</td>
                    <td class="mono">${escapeHtml(p.meter)}</td>
                    <td>${escapeHtml(p.dist)} ${escapeHtml(p.sector)}</td>
                    <td style="font-size:11.5px;">${escapeHtml(p.led)}</td>
                    <td><span class="badge ${p.result === 'Still Tamper' ? 'badge-warn' : Diag.isPollReached(p.result) ? 'badge-pass' : 'badge-fail'}">${escapeHtml(p.result)}</span></td>
                    <td class="mono" style="font-size:11px;">${escapeHtml(p.noise || '—')} / ${escapeHtml(p.peak || '—')} / ${escapeHtml(p.snr || '—')}</td>
                  </tr>`
                )
                .join('')}</tbody>
            </table></div>`
          : '<div class="empty-state" style="padding:14px;">No individual meter polls logged in this visit.</div>'
      }
    `;
    $('detailModal').classList.add('open');
  }

  async function refreshFromSheets() {
    const cfg = Sync.loadConfig();
    sheetConfigured = !!cfg.webhookUrl;
    $('setupBanner').style.display = sheetConfigured ? 'none' : 'block';

    if (!sheetConfigured) {
      $('dashStatusText').textContent = 'Local + Catalog';
      $('dashStatusDot').style.background = '#f59e0b';
      $('dashDataSource').textContent = `Catalog (${allCatalogDcus().length} DCUs) + Local Device Sessions`;
      populateSiteFilter();
      renderDashboard();
      return;
    }

    $('dashStatusText').textContent = 'Loading Sheet…';
    try {
      const data = await Sync.fetchDashboardData();
      remoteSessions = data.sessions || [];
      remotePolls = data.polls || [];
      lastFetchAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      $('dashStatusText').textContent = `Live · ${lastFetchAt}`;
      $('dashStatusDot').style.background = '#22c55e';
      $('dashDataSource').textContent = `Live Google Sheet (${remoteSessions.length} visits, ${remotePolls.length} polls) + ${allCatalogDcus().length} Fleet DCUs`;
      populateSiteFilter();
      renderDashboard();
    } catch (err) {
      $('dashStatusText').textContent = 'Sheet Error';
      $('dashStatusDot').style.background = '#ef4444';
      $('dashDataSource').textContent = `Sheet load failed (${err.message}) — showing local & catalog data`;
      populateSiteFilter();
      renderDashboard();
      toast(`Could not fetch Google Sheet: ${err.message}`);
    }
  }

  function handleJsonImport(files) {
    if (!files || !files.length) return;
    let added = 0;
    const readers = [...files].map(
      (f) =>
        new Promise((resolve) => {
          const r = new FileReader();
          r.onload = () => {
            try {
              const parsed = JSON.parse(r.result);
              if (parsed.session) {
                const payload = Sync.buildPayload(parsed.session);
                importedSessions.push(payload.summary);
                payload.polls.forEach((p) => importedPolls.push(p));
                added++;
              } else if (Array.isArray(parsed.sessions)) {
                parsed.sessions.forEach((s) => {
                  const payload = s.setup ? Sync.buildPayload(s) : { summary: s, polls: [] };
                  importedSessions.push(payload.summary);
                  payload.polls.forEach((p) => importedPolls.push(p));
                  added++;
                });
              }
            } catch (_) {}
            resolve();
          };
          r.readAsText(f);
        })
    );
    Promise.all(readers).then(() => {
      populateSiteFilter();
      renderDashboard();
      toast(`Imported ${added} diagnostic session(s)`);
    });
  }

  function exportFilteredCsv() {
    const { sessions } = getMergedData();
    if (!sessions.length) {
      toast('No diagnostic visits to export yet');
      return;
    }
    const cols = Object.keys(sessions[0]).filter((k) => !k.startsWith('_'));
    const csv = [cols, ...sessions.map((s) => cols.map((c) => s[c] ?? ''))]
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `stron_dcu_fleet_diagnostics_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(`Exported ${sessions.length} visit(s) to CSV`);
  }

  function bindEvents() {
    ['filterSite', 'filterSeverity', 'filterModule'].forEach((id) => $(id).addEventListener('change', renderDashboard));
    $('filterSearch').addEventListener('input', renderDashboard);
    $('dashRefreshBtn').addEventListener('click', refreshFromSheets);
    $('exportDashCsvBtn').addEventListener('click', exportFilteredCsv);

    const openSettings = () => {
      $('dashWebhookInput').value = Sync.loadConfig().webhookUrl;
      $('dashSyncModal').classList.add('open');
    };
    $('dashSettingsBtn').addEventListener('click', openSettings);
    $('bannerConfigBtn').addEventListener('click', openSettings);
    $('closeDashSyncBtn').addEventListener('click', () => $('dashSyncModal').classList.remove('open'));
    $('dashSyncModal').addEventListener('click', (e) => {
      if (e.target === $('dashSyncModal')) $('dashSyncModal').classList.remove('open');
    });

    $('saveDashWebhookBtn').addEventListener('click', () => {
      Sync.saveConfig({ webhookUrl: $('dashWebhookInput').value.trim(), autoSync: true });
      $('dashSyncModal').classList.remove('open');
      refreshFromSheets();
      toast('Saved Google Sheets Web App URL');
    });

    $('importJsonInput').addEventListener('change', (e) => handleJsonImport(e.target.files));
    $('importJsonBtn').addEventListener('change', (e) => handleJsonImport(e.target.files));

    document.body.addEventListener('click', (e) => {
      const target = e.target.closest('[data-inspect-session]');
      if (target) openSessionDetail(target.dataset.inspectSession);
    });
    $('closeDetailBtn').addEventListener('click', () => $('detailModal').classList.remove('open'));
    $('closeDetailBtn2').addEventListener('click', () => $('detailModal').classList.remove('open'));
    $('detailModal').addEventListener('click', (e) => {
      if (e.target === $('detailModal')) $('detailModal').classList.remove('open');
    });
  }

  bindEvents();
  refreshFromSheets();
})();
