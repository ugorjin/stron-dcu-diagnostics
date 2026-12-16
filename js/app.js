/**
 * STRON STC18-A Field Diagnostic Tool Controller
 * Offline-first multi-session state (localStorage key: stron_stc18a_offline_v2)
 * Auto-populates from window.DCU_CATALOG + StronDiag.parseDcuName() and syncs via SheetsSync.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'stron_stc18a_offline_v2';
  const CATALOG = window.DCU_CATALOG || { sites: [], generatedAt: '' };
  const Diag = window.StronDiag;
  const Sync = window.SheetsSync;

  let state = { activeId: null, sessions: [] };

  const $ = (id) => document.getElementById(id);

  function nowLocalInput() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function nowTimeHHMM() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function createEmptySession() {
    const id = `s_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    return {
      id,
      syncState: 'local', // local | synced | queued | error
      syncedAt: '',
      setup: {
        siteName: '',
        siteState: '',
        dcuCatalogId: '',
        dcuLabel: '',
        dcuName: '',
        imei: '',
        mountPole: '',
        plannedLat: null,
        plannedLng: null,
        dateTime: nowLocalInput(),
        techName: '',
        lat: '',
        lng: '',
        gridPower: 'ON_NORMAL',
        supplyHours: '',
        moduleType: 'Unknown',
        simCarrier: 'MTN',
        chipText: '',
        fieldNotes: ''
      },
      mount: {
        antennaLength: '44cm',
        coaxType: 'Direct',
        coaxLength: '',
        standoff: false,
        clearNest: false,
        ext4g: false,
        arrestor: false
      },
      mast: {
        carrier: 'MTN',
        tech: '4G LTE',
        bands: [],
        rsrp: -100,
        sinr: '',
        bearing: '',
        dropsTo2g3g: false
      },
      eth: {
        starlinkOk: false,
        laptopOk: false,
        subnetMatched: false,
        lanOnly: false,
        unmanagedSwitch: false,
        acPower: false
      },
      wizard: {
        powerLed: null,
        gprsBox: null,
        onlineLed: null,
        gprsRx: null,
        rfLed: null,
        portalOut: null
      },
      polls: []
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.sessions) && parsed.sessions.length > 0) {
          state = parsed;
          if (!state.sessions.some((s) => s.id === state.activeId)) {
            state.activeId = state.sessions[0].id;
          }
          return;
        }
      }
    } catch (_) {}
    const first = createEmptySession();
    state = { activeId: first.id, sessions: [first] };
    persistState();
  }

  function activeSession() {
    return state.sessions.find((s) => s.id === state.activeId) || state.sessions[0];
  }

  function persistState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      const ind = $('saveIndicator');
      ind.textContent = '● Saved';
      ind.style.color = 'var(--pass)';
    } catch (_) {}
  }

  function findCatalogSite(siteName) {
    return CATALOG.sites.find((s) => s.name === siteName) || null;
  }

  function findCatalogDcu(siteName, dcuId) {
    const site = findCatalogSite(siteName);
    if (!site) return null;
    return site.dcus.find((d) => d.id === dcuId) || null;
  }

  /* ---------- Site & DCU Dropdowns ---------- */
  function populateSiteDropdown() {
    const sel = $('siteSelect');
    const liveSites = CATALOG.sites.filter((s) => s.source === 'live');
    const plannedSites = CATALOG.sites.filter((s) => s.source !== 'live');

    let html = '<option value="">— Select Mini-Grid Site —</option>';
    if (liveSites.length) {
      html += '<optgroup label="Live Volta Portal Sites">';
      liveSites.forEach((s) => {
        html += `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)} (${s.dcus.length} DCU${s.dcus.length === 1 ? '' : 's'} · ${escapeHtml(s.state || 'NG')})</option>`;
      });
      html += '</optgroup>';
    }
    if (plannedSites.length) {
      html += '<optgroup label="Planned Install Pack Sites">';
      plannedSites.forEach((s) => {
        html += `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)} (${s.dcus.length} DCUs · ${escapeHtml(s.state || 'NG')})</option>`;
      });
      html += '</optgroup>';
    }
    html += '<option value="__CUSTOM__">+ Custom / Other Site</option>';
    sel.innerHTML = html;

    const totalDcus = CATALOG.sites.reduce((acc, s) => acc + s.dcus.length, 0);
    const dt = CATALOG.generatedAt ? CATALOG.generatedAt.slice(0, 10) : 'local';
    $('catalogMeta').textContent = `${CATALOG.sites.length} sites · ${totalDcus} DCUs (${dt})`;
  }

  function populateDcuDropdown(siteName, selectedDcuId) {
    const sel = $('dcuSelect');
    const site = findCatalogSite(siteName);
    if (!site) {
      sel.innerHTML = '<option value="__CUSTOM__">Custom / Manual DCU Entry</option>';
      sel.value = '__CUSTOM__';
      return;
    }

    let html = '<option value="">— Select DCU at ' + escapeHtml(site.name) + ' —</option>';
    site.dcus.forEach((d) => {
      const statusTxt =
        d.source === 'planned'
          ? 'Planned'
          : d.stronOnline
          ? d.latestOutcome === 'ANSWERED'
            ? 'Online · Relaying'
            : 'Online · NO ANSWER'
          : 'Offline';
      const metersTxt = d.boundMeters ? `${d.boundMeters}m · ` : '';
      const optionLabel = `${d.label} — ${d.portalName} (${metersTxt}${statusTxt})`;
      html += `<option value="${escapeHtml(d.id)}">${escapeHtml(optionLabel)}</option>`;
    });
    html += '<option value="__CUSTOM__">+ Custom / Swapped / Unlisted DCU</option>';
    sel.innerHTML = html;

    if (selectedDcuId && site.dcus.some((d) => d.id === selectedDcuId)) {
      sel.value = selectedDcuId;
    } else if (selectedDcuId === '__CUSTOM__') {
      sel.value = '__CUSTOM__';
    } else {
      sel.value = '';
    }
  }

  /**
   * Apply a catalog DCU selection and auto-populate every field derivable from
   * the catalog entry + DCU name parser.
   */
  function applyCatalogDcu(dcu) {
    const s = activeSession();
    const site = findCatalogSite(dcu.siteName);
    s.setup.siteName = dcu.siteName;
    s.setup.siteState = site ? site.state : '';
    s.setup.dcuCatalogId = dcu.id;
    s.setup.dcuLabel = dcu.label;
    s.setup.dcuName = dcu.portalName;
    s.setup.imei = dcu.concNo || dcu.imei || '';
    s.setup.mountPole = dcu.mountPole || '';
    s.setup.plannedLat = dcu.plannedLat;
    s.setup.plannedLng = dcu.plannedLng;

    // Infer module from DCU name & IMEI
    const parsed = Diag.parseDcuName(dcu.portalName, s.setup.imei, dcu);
    s.setup.moduleType = parsed.inferredModule;

    persistState();
    renderAll();
    toast(`Auto-populated ${dcu.label} (${dcu.portalName})`);
  }

  /* ---------- Render Functions ---------- */
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderSessionBar() {
    const sel = $('sessionSelect');
    sel.innerHTML = state.sessions
      .map((s, idx) => {
        const title = s.setup.dcuLabel || (s.setup.siteName ? `${s.setup.siteName} — ${s.setup.dcuName || 'DCU'}` : `Unnamed Session #${idx + 1}`);
        const syncIcon = s.syncState === 'synced' ? '✓ ' : s.syncState === 'queued' ? '◷ ' : '';
        return `<option value="${escapeHtml(s.id)}">${escapeHtml(syncIcon + title)}</option>`;
      })
      .join('');
    sel.value = state.activeId;
  }

  function renderSyncStatus() {
    const cfg = Sync.loadConfig();
    const qCount = Sync.getQueueCount();
    const btn = $('syncStatusBtn');
    const txt = $('syncStatusText');
    btn.classList.remove('offline', 'pending', 'error');

    if (!navigator.onLine) {
      btn.classList.add('offline');
      txt.textContent = qCount ? `Offline (${qCount} queued)` : 'Offline Mode';
    } else if (!cfg.webhookUrl) {
      btn.classList.add('pending');
      txt.textContent = qCount ? `Set Sheet URL (${qCount} queued)` : 'Connect Sheet';
    } else if (qCount > 0) {
      btn.classList.add('pending');
      txt.textContent = `Sync Pending (${qCount})`;
    } else {
      txt.textContent = 'Sheet Connected';
    }

    const s = activeSession();
    const badge = $('reportSyncBadge');
    if (s.syncState === 'synced') {
      badge.className = 'badge badge-pass';
      badge.textContent = `Synced ${s.syncedAt ? s.syncedAt.slice(11, 16) : ''}`;
    } else if (s.syncState === 'queued') {
      badge.className = 'badge badge-warn';
      badge.textContent = 'Queued for Sync';
    } else if (s.syncState === 'error') {
      badge.className = 'badge badge-fail';
      badge.textContent = 'Sync Retry Needed';
    } else {
      badge.className = 'badge badge-neutral';
      badge.textContent = 'Local Device Only';
    }
  }

  function renderSetupTab() {
    const s = activeSession();
    const u = s.setup;
    const isKnownSite = !!findCatalogSite(u.siteName);

    if (isKnownSite) {
      $('siteSelect').value = u.siteName;
      $('customSiteRow').style.display = 'none';
      populateDcuDropdown(u.siteName, u.dcuCatalogId);
    } else if (u.siteName) {
      $('siteSelect').value = '__CUSTOM__';
      $('customSiteRow').style.display = 'grid';
      $('customSiteName').value = u.siteName;
      $('customSiteState').value = u.siteState || '';
      populateDcuDropdown('', '__CUSTOM__');
    } else {
      $('siteSelect').value = '';
      $('customSiteRow').style.display = 'none';
      populateDcuDropdown('', '');
    }

    $('dcuNameInput').value = u.dcuName || '';
    $('imeiInput').value = u.imei || '';
    $('mountPoleInput').value = u.mountPole || '';
    $('dateTimeInput').value = u.dateTime || '';
    $('techNameInput').value = u.techName || '';
    $('gridPowerSelect').value = u.gridPower || 'ON_NORMAL';
    $('supplyHoursInput').value = u.supplyHours || '';
    $('latInput').value = u.lat || '';
    $('lngInput').value = u.lng || '';
    $('moduleTypeSelect').value = u.moduleType || 'Unknown';
    $('simCarrierSelect').value = u.simCarrier || 'MTN';
    $('chipTextInput').value = u.chipText || '';
    $('fieldNotesInput').value = u.fieldNotes || '';

    // Mount fields
    $('antennaLengthSelect').value = s.mount.antennaLength || '44cm';
    $('coaxTypeSelect').value = s.mount.coaxType || 'Direct';
    $('coaxLengthInput').value = s.mount.coaxLength || '';
    $('chkStandoff').checked = !!s.mount.standoff;
    $('chkClearNest').checked = !!s.mount.clearNest;
    $('chkExt4g').checked = !!s.mount.ext4g;
    $('chkArrestor').checked = !!s.mount.arrestor;

    // Catalog DCU Intel Box
    const catDcu = findCatalogDcu(u.siteName, u.dcuCatalogId);
    const intelBox = $('dcuIntelBox');
    const srcBadge = $('dcuSourceBadge');
    if (catDcu) {
      intelBox.style.display = 'block';
      srcBadge.className = catDcu.source === 'live' ? 'badge badge-info' : 'badge badge-neutral';
      srcBadge.textContent = catDcu.source === 'live' ? 'Volta Live Catalog' : 'Install Plan Pack';
      $('intelTitle').textContent = `${catDcu.label} · ${catDcu.portalName}`;

      const badges = [];
      if (catDcu.source === 'planned') {
        badges.push('<span class="badge badge-neutral">Planned</span>');
      } else if (catDcu.stronOnline) {
        badges.push('<span class="badge badge-pass">Portal Online</span>');
        badges.push(
          catDcu.latestOutcome === 'ANSWERED'
            ? '<span class="badge badge-pass">Relaying OK</span>'
            : '<span class="badge badge-fail">Not Relaying</span>'
        );
      } else {
        badges.push('<span class="badge badge-fail">Portal Offline</span>');
      }
      $('intelBadges').innerHTML = badges.join('');

      const kvs = [
        ['Mount Pole', catDcu.mountPole || '—'],
        ['Bound / Plan Meters', `${catDcu.boundMeters || 0} / ${catDcu.plannedMeters || '—'}`],
        ['Planned P90 Reach', catDcu.plannedP90m ? `${catDcu.plannedP90m} m` : '—'],
        ['Planned GPS', catDcu.plannedLat ? `${catDcu.plannedLat}, ${catDcu.plannedLng}` : '—'],
        ['Last Portal Seen', catDcu.stronStatusAt ? catDcu.stronStatusAt.replace('T', ' ').slice(0, 16) + ' UTC' : '—']
      ];
      $('intelGrid').innerHTML = kvs
        .map(([k, v]) => `<div class="intel-kv"><span class="intel-k">${k}</span><span class="intel-v mono">${escapeHtml(v)}</span></div>`)
        .join('');
    } else {
      intelBox.style.display = 'none';
      srcBadge.className = 'badge badge-neutral';
      srcBadge.textContent = u.dcuName ? 'Custom DCU' : 'Select DCU';
    }

    // DCU Name Inference & Fleet Alerts
    const parsed = Diag.parseDcuName(u.dcuName, u.imei, catDcu);
    $('nameAlertsBox').innerHTML = parsed.flags
      .map(
        (f) => `<div class="alert alert-${f.level}">
          <div class="alert-title">${f.level === 'fail' ? 'Critical Flag' : f.level === 'warn' ? 'Auto-Detected Advisory' : 'DCU Name Inference'}</div>
          <div>${escapeHtml(f.text)}</div>
        </div>`
      )
      .join('');

    // GPS delta badge & Maps link
    const gpsBadge = $('gpsDeltaBadge');
    const mapsLink = $('openMapsLink');
    const usePlannedBtn = $('usePlannedGpsBtn');
    usePlannedBtn.disabled = !(u.plannedLat && u.plannedLng);

    if (u.lat && u.lng) {
      mapsLink.style.display = 'inline-flex';
      mapsLink.href = `https://www.google.com/maps?q=${encodeURIComponent(`${u.lat},${u.lng}`)}`;
      if (u.plannedLat && u.plannedLng) {
        const delta = Diag.haversineMeters(u.lat, u.lng, u.plannedLat, u.plannedLng);
        if (delta !== null) {
          gpsBadge.className = delta <= 25 ? 'badge badge-pass' : delta <= 100 ? 'badge badge-warn' : 'badge badge-fail';
          gpsBadge.textContent = `${delta} m from planned pole`;
        }
      } else {
        gpsBadge.className = 'badge badge-pass';
        gpsBadge.textContent = 'GPS Captured';
      }
    } else {
      mapsLink.style.display = 'none';
      gpsBadge.className = 'badge badge-neutral';
      gpsBadge.textContent = u.plannedLat ? 'Planned GPS Ready' : 'No GPS Yet';
    }

    // Module summary badge & alert
    const spec = Diag.MODULE_SPECS[u.moduleType] || Diag.MODULE_SPECS.Unknown;
    const mBadge = $('moduleVerdictBadge');
    mBadge.className = `badge badge-${spec.nigeriaVerdict}`;
    mBadge.textContent = spec.tech;
    const mAlert = $('moduleSummaryAlert');
    mAlert.className = `alert alert-${spec.nigeriaVerdict === 'pass' ? 'pass' : spec.nigeriaVerdict === 'fail' ? 'fail' : 'warn'}`;
    mAlert.innerHTML = `<div class="alert-title">${escapeHtml(spec.label)}</div><div>${escapeHtml(spec.summary)}</div>`;

    // Update Tab 2 label to reflect Ethernet vs Cellular
    $('tabBtnMast').textContent = u.moduleType === 'Ethernet' ? '2. Ethernet / Starlink' : '2. Mast & Backhaul';
    const mobMast = $('mobTabMast');
    if (mobMast) mobMast.textContent = u.moduleType === 'Ethernet' ? 'Ethernet' : 'Mast';
  }

  function renderMastTab() {
    const s = activeSession();
    const isEth = s.setup.moduleType === 'Ethernet';
    $('cellularBackhaulBox').style.display = isEth ? 'none' : 'block';
    $('ethernetBackhaulBox').style.display = isEth ? 'block' : 'none';

    if (!isEth) {
      $('mastCarrierSelect').value = s.mast.carrier || 'MTN';
      $('carrierBandHint').textContent = Diag.CARRIER_BANDS[s.mast.carrier || 'MTN'] || '';
      $('mastTechSelect').value = s.mast.tech || '4G LTE';
      const rsrpVal = s.mast.rsrp ?? -100;
      $('rsrpSlider').value = rsrpVal;
      if ($('rsrpNumInput')) $('rsrpNumInput').value = rsrpVal;
      if ($('rsrpMetricLabel')) {
        $('rsrpMetricLabel').textContent =
          s.mast.tech === '2G GSM/EDGE Only' ? '2G RxLev Signal Strength' : '4G RSRP Signal Strength';
      }
      $('rsrpReadout').textContent = `${rsrpVal} dBm`;
      $('sinrInput').value = s.mast.sinr ?? '';
      $('bearingInput').value = s.mast.bearing || '';
      $('chkDrops2g3g').checked = !!s.mast.dropsTo2g3g;

      // Render band pills
      const selectedBands = new Set(s.mast.bands || []);
      $('bandPills').innerHTML = Diag.ALL_BANDS.map(
        (b) => `<button type="button" class="pill ${selectedBands.has(b.id) ? 'selected' : ''}" aria-pressed="${selectedBands.has(b.id) ? 'true' : 'false'}" data-band="${b.id}">${b.label}</button>`
      ).join('');

      // Signal quality & Compatibility Engine
      const comp = Diag.evaluateCompatibility(s.setup.moduleType, s.mast);
      const sqBadge = $('signalQualityBadge');
      sqBadge.className = `badge badge-${comp.signal.level}`;
      sqBadge.textContent = comp.signal.label;

      const rsrpEl = $('rsrpReadout');
      rsrpEl.style.color = comp.signal.level === 'pass' ? 'var(--pass)' : comp.signal.level === 'fail' ? 'var(--fail)' : 'var(--warn)';

      $('compatModuleName').textContent = comp.spec.short;
      const cvBadge = $('compatVerdictBadge');
      cvBadge.className = `badge badge-${comp.verdict}`;
      cvBadge.textContent = comp.verdict === 'pass' ? 'Compatible' : comp.verdict === 'fail' ? 'Incompatible / Fail' : 'Advisory / Verify';

      $('compatResultBox').innerHTML = `
        <div class="alert alert-${comp.verdict}">
          <div class="alert-title">Findings</div>
          <ul style="margin:4px 0 0; padding-left:18px;">
            ${comp.issues.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}
          </ul>
        </div>
        <div class="alert alert-info">
          <div class="alert-title">Recommended Field Actions</div>
          <ul style="margin:4px 0 0; padding-left:18px;">
            ${comp.recommendations.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}
          </ul>
        </div>`;
    } else {
      $('ethStarlinkOk').checked = !!s.eth.starlinkOk;
      $('ethLaptopOk').checked = !!s.eth.laptopOk;
      $('ethSubnetMatched').checked = !!s.eth.subnetMatched;
      $('ethLanOnly').checked = !!s.eth.lanOnly;
      $('ethSwitch').checked = !!s.eth.unmanagedSwitch;
      $('ethAcPower').checked = !!s.eth.acPower;

      const ethRes = Diag.evaluateEthernet(s.eth);
      const badge = $('ethVerdictBadge');
      badge.className = `badge badge-${ethRes.verdict}`;
      badge.textContent = ethRes.verdict === 'pass' ? 'Ready' : ethRes.verdict === 'fail' ? 'Action Needed' : 'Check Traps';

      $('ethDiagnosisBox').innerHTML = `
        <div class="alert alert-${ethRes.verdict}">
          <div class="alert-title">Ethernet Troubleshooting Next Steps</div>
          <ul style="margin:4px 0 0; padding-left:18px;">
            ${ethRes.actions.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}
          </ul>
        </div>`;
    }
  }

  function renderWizardTab() {
    const s = activeSession();
    const w = s.wizard;
    const isEth = s.setup.moduleType === 'Ethernet';

    if ($('wiz2CellBay')) $('wiz2CellBay').style.display = isEth ? 'none' : 'block';
    if ($('wiz2EthBay')) $('wiz2EthBay').style.display = isEth ? 'block' : 'none';

    // Progressive step reveal
    $('wizStep1').style.display = 'block';
    $('wizStep2').style.display = w.powerLed === 'steady_yellow' ? 'block' : 'none';
    $('wizStep3').style.display = w.powerLed === 'steady_yellow' && w.onlineLed === 'steady_green' ? 'block' : 'none';
    $('wizStep4').style.display =
      w.powerLed === 'steady_yellow' && w.onlineLed === 'steady_green' && w.gprsRx === 'flashes_green' ? 'block' : 'none';
    $('wizStep5').style.display =
      w.powerLed === 'steady_yellow' && w.onlineLed === 'steady_green' && w.gprsRx === 'flashes_green' && w.rfLed === 'flashes_green'
        ? 'block'
        : 'none';

    // Highlight selected choices
    document.querySelectorAll('[data-wiz]').forEach((btn) => {
      const k = btn.dataset.wiz;
      const v = btn.dataset.val;
      btn.classList.toggle('selected', w[k] === v);
    });

    // Final synthesized diagnosis
    const diag = Diag.getFinalDiagnosis(s);
    const sevBadge = $('finalSevBadge');
    sevBadge.className = `badge badge-${diag.severity}`;
    sevBadge.textContent = diag.severity === 'pass' ? 'Healthy / Pass' : diag.severity === 'fail' ? 'Fault Isolated' : 'Warning / Check';

    $('finalDiagnosisBox').innerHTML = `
      <div class="alert alert-${diag.severity}">
        <div class="alert-title">${escapeHtml(diag.headline)}</div>
        ${
          diag.rootCauses.length
            ? `<div style="margin-top:6px;"><strong>Contributing Factors:</strong><ul style="margin:4px 0 0; padding-left:18px;">${diag.rootCauses
                .map((c) => `<li>${escapeHtml(c)}</li>`)
                .join('')}</ul></div>`
            : ''
        }
      </div>
      ${
        diag.actions.length
          ? `<div class="alert alert-info">
              <div class="alert-title">Prioritized Action Plan</div>
              <ol style="margin:4px 0 0; padding-left:18px;">${diag.actions.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}</ol>
            </div>`
          : ''
      }`;
  }

  function renderPollsTab() {
    const s = activeSession();
    const polls = s.polls || [];
    $('pollCountBadge').textContent = polls.length;
    if ($('mobPollCountBadge')) $('mobPollCountBadge').textContent = polls.length;

    const bands = ['0-100m', '100-200m', '200-300m', '300m+'];
    const totalReached = polls.filter((p) => Diag.isPollReached(p.result)).length;
    const totalTamper = polls.filter((p) => p.result === 'Still Tamper').length;
    const totalFail = polls.length - totalReached;
    const pctAll = polls.length ? Math.round((totalReached / polls.length) * 100) : 0;

    if ($('stTotalPolls')) $('stTotalPolls').textContent = polls.length;
    if ($('stReachRate')) $('stReachRate').textContent = `${pctAll}%`;
    if ($('stStillTamper')) $('stStillTamper').textContent = totalTamper;
    if ($('stUncleared')) $('stUncleared').textContent = totalFail;

    $('pollSummaryLine').textContent = polls.length
      ? `RF Reached: ${totalReached}/${polls.length} (${pctAll}%)${totalTamper ? ` incl. ${totalTamper} Still Tamper` : ''} across ${new Set(polls.map((p) => p.sector)).size} compass sector(s).`
      : 'No polls logged in this session yet.';

    $('reachBarsBox').innerHTML = bands
      .map((b) => {
        const sub = polls.filter((p) => p.dist === b);
        const ok = sub.filter((p) => Diag.isPollReached(p.result)).length;
        const pct = sub.length ? Math.round((ok / sub.length) * 100) : 0;
        const cls = !sub.length ? '' : pct >= 75 ? '' : pct >= 45 ? 'warn' : 'fail';
        return `<div class="reach-item">
          <div class="reach-top"><span>${b}</span><span class="mono">${sub.length ? `${ok}/${sub.length} (${pct}%)` : '—'}</span></div>
          <div class="bar-track"><div class="bar-fill ${cls}" style="width:${pct}%;"></div></div>
        </div>`;
      })
      .join('');

    const tbody = $('pollsTableBody');
    if (!polls.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Log your first meter poll above (start with 0–100 m close-range meters).</td></tr>';
      return;
    }

    tbody.innerHTML = polls
      .slice()
      .reverse()
      .map((p) => {
        const badgeCls =
          p.result === 'Still Tamper'
            ? 'badge-warn'
            : Diag.isPollReached(p.result)
            ? 'badge-pass'
            : 'badge-fail';
        const rfText =
          p.noise || p.peak
            ? `${p.noise || '—'} / ${p.peak || '—'} dBm${p.snr ? ` (SNR ${p.snr} dB)` : ''}`
            : '—';
        return `<tr>
          <td class="mono">${escapeHtml(p.time)}</td>
          <td class="mono"><strong>${escapeHtml(p.meter)}</strong>${p.notes ? `<div style="font-size:11px;color:var(--ink-muted);">${escapeHtml(p.notes)}</div>` : ''}</td>
          <td>${escapeHtml(p.dist)} · <strong>${escapeHtml(p.sector)}</strong></td>
          <td style="font-size:12px;">${escapeHtml(p.led)}</td>
          <td><span class="badge ${badgeCls}">${escapeHtml(p.result)}</span></td>
          <td class="mono" style="font-size:11.5px;">${escapeHtml(rfText)}</td>
          <td><button type="button" class="btn btn-danger btn-sm" data-del-poll="${escapeHtml(p.id)}">✕</button></td>
        </tr>`;
      })
      .join('');
  }

  function renderReportTab() {
    const s = activeSession();
    const diag = Diag.getFinalDiagnosis(s);
    $('reportPreview').textContent = Diag.formatWhatsAppReport(s, diag);
  }

  function renderAll() {
    renderSessionBar();
    renderSyncStatus();
    renderSetupTab();
    renderMastTab();
    renderWizardTab();
    renderPollsTab();
    renderReportTab();
  }

  /* ---------- Event Wiring ---------- */
  function bindEvents() {
    // Tab switching (syncs both desktop top bar and mobile bottom nav)
    document.querySelectorAll('.tab-btn[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        document.querySelectorAll('.tab-btn[data-tab]').forEach((b) => {
          const isAct = b.dataset.tab === target;
          b.classList.toggle('active', isAct);
          if (b.getAttribute('role') === 'tab') b.setAttribute('aria-selected', isAct ? 'true' : 'false');
        });
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${target}`));
        window.scrollTo({ top: 0, behavior: 'smooth' });
        if (target === 'report') renderReportTab();
        if (target === 'wizard') renderWizardTab();
      });
    });

    // Session controls
    $('sessionSelect').addEventListener('change', (e) => {
      state.activeId = e.target.value;
      persistState();
      renderAll();
    });

    $('newSessionBtn').addEventListener('click', () => {
      const s = createEmptySession();
      const prev = activeSession();
      if (prev && prev.setup.techName) s.setup.techName = prev.setup.techName;
      state.sessions.unshift(s);
      state.activeId = s.id;
      persistState();
      renderAll();
      toast('Started new diagnostic session');
    });

    $('deleteSessionBtn').addEventListener('click', () => {
      if (state.sessions.length <= 1) {
        if (!confirm('Reset the current session to blank?')) return;
        const fresh = createEmptySession();
        state.sessions = [fresh];
        state.activeId = fresh.id;
      } else {
        if (!confirm('Delete this session from this device?')) return;
        state.sessions = state.sessions.filter((s) => s.id !== state.activeId);
        state.activeId = state.sessions[0].id;
      }
      persistState();
      renderAll();
      toast('Session removed');
    });

    // Site & DCU cascade
    $('siteSelect').addEventListener('change', (e) => {
      const val = e.target.value;
      const s = activeSession();
      if (val === '__CUSTOM__') {
        s.setup.siteName = $('customSiteName').value.trim() || 'Custom Site';
        s.setup.dcuCatalogId = '__CUSTOM__';
        $('customSiteRow').style.display = 'grid';
      } else {
        const site = findCatalogSite(val);
        s.setup.siteName = val;
        s.setup.siteState = site ? site.state : '';
        s.setup.dcuCatalogId = '';
        s.setup.dcuLabel = '';
        $('customSiteRow').style.display = 'none';
      }
      persistState();
      renderAll();
    });

    $('customSiteName').addEventListener('input', (e) => {
      activeSession().setup.siteName = e.target.value;
      persistState();
      renderSessionBar();
      renderReportTab();
    });
    $('customSiteState').addEventListener('input', (e) => {
      activeSession().setup.siteState = e.target.value;
      persistState();
    });

    $('dcuSelect').addEventListener('change', (e) => {
      const val = e.target.value;
      const s = activeSession();
      if (!val || val === '__CUSTOM__') {
        s.setup.dcuCatalogId = val;
        s.setup.dcuLabel = '';
        s.setup.plannedLat = null;
        s.setup.plannedLng = null;
        persistState();
        renderAll();
        return;
      }
      const dcu = findCatalogDcu(s.setup.siteName, val);
      if (dcu) applyCatalogDcu(dcu);
    });

    // Live auto-parse when user edits DCU Name or IMEI manually
    $('dcuNameInput').addEventListener('input', (e) => {
      const s = activeSession();
      s.setup.dcuName = e.target.value;
      const parsed = Diag.parseDcuName(s.setup.dcuName, s.setup.imei);
      if (parsed.moduleConfidence !== 'low') {
        s.setup.moduleType = parsed.inferredModule;
      }
      persistState();
      renderSetupTab();
      renderMastTab();
      renderWizardTab();
      renderReportTab();
    });

    $('imeiInput').addEventListener('input', (e) => {
      const s = activeSession();
      s.setup.imei = e.target.value;
      persistState();
      renderSetupTab();
      renderReportTab();
    });

    // Standard Setup bindings
    const bindSetupInput = (id, key) => {
      $(id).addEventListener('input', (e) => {
        activeSession().setup[key] = e.target.value;
        persistState();
        if (key === 'lat' || key === 'lng' || key === 'gridPower') {
          renderSetupTab();
          renderWizardTab();
        }
        renderReportTab();
      });
    };
    bindSetupInput('mountPoleInput', 'mountPole');
    bindSetupInput('dateTimeInput', 'dateTime');
    bindSetupInput('techNameInput', 'techName');
    bindSetupInput('gridPowerSelect', 'gridPower');
    bindSetupInput('supplyHoursInput', 'supplyHours');
    bindSetupInput('latInput', 'lat');
    bindSetupInput('lngInput', 'lng');
    bindSetupInput('simCarrierSelect', 'simCarrier');
    bindSetupInput('chipTextInput', 'chipText');
    bindSetupInput('fieldNotesInput', 'fieldNotes');

    $('moduleTypeSelect').addEventListener('change', (e) => {
      activeSession().setup.moduleType = e.target.value;
      persistState();
      renderSetupTab();
      renderMastTab();
      renderWizardTab();
      renderReportTab();
    });

    // GPS capture
    $('captureGpsBtn').addEventListener('click', () => {
      if (!navigator.geolocation) {
        toast('Geolocation not supported on this browser');
        return;
      }
      $('captureGpsBtn').textContent = 'Locating…';
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const s = activeSession();
          s.setup.lat = pos.coords.latitude.toFixed(6);
          s.setup.lng = pos.coords.longitude.toFixed(6);
          persistState();
          renderSetupTab();
          renderReportTab();
          $('captureGpsBtn').textContent = 'Capture Pole GPS';
          toast(`GPS captured (±${Math.round(pos.coords.accuracy)} m)`);
        },
        (err) => {
          $('captureGpsBtn').textContent = 'Capture Pole GPS';
          toast(`GPS error: ${err.message}`);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
      );
    });

    $('usePlannedGpsBtn').addEventListener('click', () => {
      const s = activeSession();
      if (s.setup.plannedLat && s.setup.plannedLng) {
        s.setup.lat = String(s.setup.plannedLat);
        s.setup.lng = String(s.setup.plannedLng);
        persistState();
        renderSetupTab();
        renderReportTab();
        toast('Copied planned pole GPS coordinates');
      }
    });

    // Mount fields
    const bindMount = (id, key, isCheck) => {
      $(id).addEventListener(isCheck ? 'change' : 'input', (e) => {
        activeSession().mount[key] = isCheck ? e.target.checked : e.target.value;
        persistState();
        renderWizardTab();
        renderReportTab();
      });
    };
    bindMount('antennaLengthSelect', 'antennaLength', false);
    bindMount('coaxTypeSelect', 'coaxType', false);
    bindMount('coaxLengthInput', 'coaxLength', false);
    bindMount('chkStandoff', 'standoff', true);
    bindMount('chkClearNest', 'clearNest', true);
    bindMount('chkExt4g', 'ext4g', true);
    bindMount('chkArrestor', 'arrestor', true);

    // Tab 2 Cellular controls
    $('mastCarrierSelect').addEventListener('change', (e) => {
      activeSession().mast.carrier = e.target.value;
      persistState();
      renderMastTab();
      renderWizardTab();
    });
    $('mastTechSelect').addEventListener('change', (e) => {
      activeSession().mast.tech = e.target.value;
      persistState();
      renderMastTab();
      renderWizardTab();
    });
    const syncRsrp = (rawVal) => {
      const n = Math.max(-130, Math.min(-60, parseInt(rawVal, 10) || -100));
      activeSession().mast.rsrp = n;
      persistState();
      renderMastTab();
      renderWizardTab();
    };
    $('rsrpSlider').addEventListener('input', (e) => syncRsrp(e.target.value));
    if ($('rsrpNumInput')) {
      $('rsrpNumInput').addEventListener('change', (e) => syncRsrp(e.target.value));
    }
    $('sinrInput').addEventListener('input', (e) => {
      activeSession().mast.sinr = e.target.value;
      persistState();
      renderMastTab();
      renderWizardTab();
    });
    $('bearingInput').addEventListener('input', (e) => {
      activeSession().mast.bearing = e.target.value;
      persistState();
    });
    $('chkDrops2g3g').addEventListener('change', (e) => {
      activeSession().mast.dropsTo2g3g = e.target.checked;
      persistState();
      renderMastTab();
      renderWizardTab();
    });

    $('bandPills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-band]');
      if (!btn) return;
      const band = btn.dataset.band;
      const s = activeSession();
      const set = new Set(s.mast.bands || []);
      if (set.has(band)) set.delete(band);
      else set.add(band);
      s.mast.bands = [...set];
      persistState();
      renderMastTab();
      renderWizardTab();
    });

    // Tab 2 Ethernet controls
    const bindEth = (id, key) => {
      $(id).addEventListener('change', (e) => {
        activeSession().eth[key] = e.target.checked;
        persistState();
        renderMastTab();
        renderWizardTab();
      });
    };
    bindEth('ethStarlinkOk', 'starlinkOk');
    bindEth('ethLaptopOk', 'laptopOk');
    bindEth('ethSubnetMatched', 'subnetMatched');
    bindEth('ethLanOnly', 'lanOnly');
    bindEth('ethSwitch', 'unmanagedSwitch');
    bindEth('ethAcPower', 'acPower');

    // Tab 3 LED Wizard (tap active button again to toggle off)
    document.querySelectorAll('[data-wiz]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = activeSession();
        const k = btn.dataset.wiz;
        const v = btn.dataset.val;
        s.wizard[k] = s.wizard[k] === v ? null : v;
        if (k === 'powerLed' && s.wizard.powerLed !== 'steady_yellow') {
          s.wizard.modeLed = null;
          s.wizard.gprsBox = null;
          s.wizard.bayRightLed = null;
          s.wizard.onlineLed = null;
          s.wizard.gprsRx = null;
          s.wizard.rfLed = null;
          s.wizard.portalOut = null;
        }
        if (k === 'onlineLed' && s.wizard.onlineLed !== 'steady_green') {
          s.wizard.gprsRx = null;
          s.wizard.rfLed = null;
          s.wizard.portalOut = null;
        }
        if (k === 'gprsRx' && s.wizard.gprsRx !== 'flashes_green') {
          s.wizard.rfLed = null;
          s.wizard.portalOut = null;
        }
        if (k === 'rfLed' && s.wizard.rfLed !== 'flashes_green') {
          s.wizard.portalOut = null;
        }
        persistState();
        renderWizardTab();
        renderReportTab();
      });
    });

    $('resetWizardBtn').addEventListener('click', () => {
      activeSession().wizard = { powerLed: null, modeLed: null, gprsBox: null, bayRightLed: null, onlineLed: null, gprsRx: null, rfLed: null, portalOut: null };
      persistState();
      renderWizardTab();
      renderReportTab();
    });

    // Tab 4 Poll Logger + live SNR
    const updateLiveSnr = () => {
      const n = parseFloat($('pollNoiseInput').value);
      const pk = parseFloat($('pollPeakInput').value);
      const badge = $('liveSnrBadge');
      if (Number.isFinite(n) && Number.isFinite(pk)) {
        const snr = (pk - n).toFixed(1);
        badge.className = `badge ${snr >= 15 ? 'badge-pass' : snr >= 8 ? 'badge-warn' : 'badge-fail'}`;
        badge.textContent = `SNR: ${snr} dB`;
      } else {
        badge.className = 'badge badge-neutral';
        badge.textContent = 'SNR: —';
      }
    };
    $('pollNoiseInput').addEventListener('input', updateLiveSnr);
    $('pollPeakInput').addEventListener('input', updateLiveSnr);

    $('pollForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const meter = $('pollMeterInput').value.trim();
      if (!meter) return;
      const noise = $('pollNoiseInput').value.trim();
      const peak = $('pollPeakInput').value.trim();
      const nNum = parseFloat(noise), pNum = parseFloat(peak);
      const snr = Number.isFinite(nNum) && Number.isFinite(pNum) ? (pNum - nNum).toFixed(1) : '';

      activeSession().polls.push({
        id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        time: nowTimeHHMM(),
        meter,
        dist: $('pollDistSelect').value,
        sector: $('pollSectorSelect').value,
        led: $('pollLedSelect').value,
        result: $('pollResultSelect').value,
        noise,
        peak,
        snr,
        notes: $('pollNotesInput').value.trim()
      });

      $('pollMeterInput').value = '';
      $('pollNotesInput').value = '';
      persistState();
      renderPollsTab();
      renderWizardTab();
      renderReportTab();
      toast(`Logged poll for meter ${meter}`);
    });

    $('pollsTableBody').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-del-poll]');
      if (!btn) return;
      const pid = btn.dataset.delPoll;
      const s = activeSession();
      s.polls = s.polls.filter((p) => p.id !== pid);
      persistState();
      renderPollsTab();
      renderWizardTab();
      renderReportTab();
    });

    $('clearPollsBtn').addEventListener('click', () => {
      if (!activeSession().polls.length) return;
      if (!confirm('Clear all logged polls for this session?')) return;
      activeSession().polls = [];
      persistState();
      renderPollsTab();
      renderWizardTab();
      renderReportTab();
    });

    // Tab 5 Export & Sync
    $('copyWhatsAppBtn').addEventListener('click', async () => {
      const txt = $('reportPreview').textContent;
      try {
        await navigator.clipboard.writeText(txt);
        toast('WhatsApp report copied to clipboard');
      } catch (_) {
        const ta = document.createElement('textarea');
        ta.value = txt;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        toast('WhatsApp report copied');
      }
    });

    $('downloadJsonBtn').addEventListener('click', () => {
      const s = activeSession();
      const payload = Sync.buildPayload(s);
      const blob = new Blob([JSON.stringify({ session: s, summary: payload.summary }, null, 2)], { type: 'application/json' });
      const fname = `stron_diag_${(s.setup.siteName || 'site').toLowerCase().replace(/\W+/g, '_')}_${(s.setup.dcuName || 'dcu').replace(/\W+/g, '_')}.json`;
      downloadBlob(blob, fname);
      toast('Downloaded JSON report');
    });

    $('downloadCsvBtn').addEventListener('click', () => {
      const s = activeSession();
      const p = Sync.buildPayload(s);
      const rows = [Object.keys(p.summary), Object.values(p.summary)];
      const csv = rows
        .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
        .join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const fname = `stron_summary_${(s.setup.siteName || 'site').toLowerCase().replace(/\W+/g, '_')}_${(s.setup.dcuName || 'dcu').replace(/\W+/g, '_')}.csv`;
      downloadBlob(blob, fname);
      toast('Downloaded Summary CSV');
    });

    const downloadPollsCsv = () => {
      const s = activeSession();
      const polls = s.polls || [];
      if (!polls.length) {
        toast('No meter polls logged yet');
        return;
      }
      const hdr = ['Site', 'DCU', 'IMEI', 'Time', 'Meter', 'Distance', 'Sector', 'LED_Sequence', 'Outcome', 'Noise_dBm', 'Peak_dBm', 'SNR_dB', 'Notes'];
      const rows = polls.map((p) => [
        s.setup.siteName, s.setup.dcuLabel || s.setup.dcuName, s.setup.imei,
        p.time, p.meter, p.dist, p.sector, p.led, p.result, p.noise, p.peak, p.snr, p.notes
      ]);
      const csv = [hdr, ...rows]
        .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
        .join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const fname = `stron_polls_${(s.setup.siteName || 'site').toLowerCase().replace(/\W+/g, '_')}_${(s.setup.dcuName || 'dcu').replace(/\W+/g, '_')}.csv`;
      downloadBlob(blob, fname);
      toast(`Downloaded ${polls.length} meter poll(s) CSV`);
    };
    if ($('downloadPollsCsvBtn')) $('downloadPollsCsvBtn').addEventListener('click', downloadPollsCsv);
    if ($('downloadPollsCsvBtn2')) $('downloadPollsCsvBtn2').addEventListener('click', downloadPollsCsv);

    const handleSyncClick = async () => {
      const s = activeSession();
      if (!s.setup.siteName && !s.setup.dcuName) {
        toast('Select a Site and DCU before syncing');
        return;
      }
      const btn = $('submitSheetBtn');
      const qBtn = $('quickSyncBtn');
      btn.disabled = true;
      qBtn.disabled = true;
      btn.textContent = 'Syncing…';
      qBtn.textContent = 'Syncing…';
      const res = await Sync.syncSession(s);
      if (res.status === 'synced') {
        s.syncState = 'synced';
        s.syncedAt = new Date().toISOString();
      } else if (res.status === 'queued_no_webhook') {
        s.syncState = 'queued';
        openSyncModal();
      } else if (res.status === 'queued_offline') {
        s.syncState = 'queued';
      } else {
        s.syncState = 'error';
      }
      persistState();
      renderSessionBar();
      renderSyncStatus();
      btn.disabled = false;
      qBtn.disabled = false;
      btn.textContent = 'Submit Session to Google Sheet';
      qBtn.textContent = 'Sync Sheet';
      toast(res.message);
    };

    $('submitSheetBtn').addEventListener('click', handleSyncClick);
    $('quickSyncBtn').addEventListener('click', handleSyncClick);

    // Sync Settings Modal
    $('syncStatusBtn').addEventListener('click', openSyncModal);
    $('openSyncSettingsBtn').addEventListener('click', openSyncModal);
    $('closeSyncModalBtn').addEventListener('click', () => $('syncModal').classList.remove('open'));
    $('syncModal').addEventListener('click', (e) => {
      if (e.target === $('syncModal')) $('syncModal').classList.remove('open');
    });

    $('saveSyncSettingsBtn').addEventListener('click', async () => {
      const url = $('webhookUrlInput').value.trim();
      Sync.saveConfig({ webhookUrl: url, autoSync: $('autoSyncChk').checked });
      renderSyncStatus();
      $('syncModal').classList.remove('open');
      toast(url ? 'Google Sheets URL saved' : 'Cleared Sheets URL');
      if (url && Sync.getQueueCount() > 0 && navigator.onLine) {
        const res = await Sync.flushQueue();
        if (res.synced > 0) {
          toast(`Auto-synced ${res.synced} queued session(s)!`);
          renderSyncStatus();
        }
      }
    });

    $('flushQueueBtn').addEventListener('click', async () => {
      const res = await Sync.flushQueue();
      renderSyncStatus();
      updateQueueSummary();
      toast(res.synced > 0 ? `Synced ${res.synced} session(s) (${res.remaining} left)` : `Nothing synced (${res.remaining} in queue)`);
    });

    $('copyTechLinkBtn').addEventListener('click', async () => {
      const url = $('webhookUrlInput').value.trim() || Sync.loadConfig().webhookUrl;
      if (!url) {
        toast('Paste your Apps Script /exec URL first');
        return;
      }
      const shareUrl = `${window.location.origin}${window.location.pathname}?webhook=${encodeURIComponent(url)}`;
      try {
        await navigator.clipboard.writeText(shareUrl);
        toast('Copied pre-configured tech link!');
      } catch (_) {
        prompt('Copy this pre-configured link for field engineers:', shareUrl);
      }
    });

    // Online/Offline reactive auto-flush
    window.addEventListener('online', async () => {
      renderSyncStatus();
      const cfg = Sync.loadConfig();
      if (cfg.autoSync && cfg.webhookUrl && Sync.getQueueCount() > 0) {
        const res = await Sync.flushQueue();
        if (res.synced > 0) {
          state.sessions.forEach((s) => {
            if (s.syncState === 'queued' && !Sync.loadQueue()[s.id]) {
              s.syncState = 'synced';
              s.syncedAt = new Date().toISOString();
            }
          });
          persistState();
          renderSessionBar();
          renderSyncStatus();
          toast(`Back online — synced ${res.synced} queued session(s)`);
        }
      }
    });
    window.addEventListener('offline', renderSyncStatus);
  }

  function updateQueueSummary() {
    const q = Sync.loadQueue();
    const ids = Object.keys(q);
    $('queueSummaryBox').innerHTML = ids.length
      ? `<strong>${ids.length} session(s) waiting in offline sync queue.</strong>${
          q[ids[0]].lastError ? `<div style="margin-top:4px;font-size:12px;">Last error: ${escapeHtml(q[ids[0]].lastError)}</div>` : ''
        }`
      : 'Sync queue is empty — all submitted sessions are up to date.';
  }

  function openSyncModal() {
    const cfg = Sync.loadConfig();
    $('webhookUrlInput').value = cfg.webhookUrl;
    $('autoSyncChk').checked = cfg.autoSync;
    updateQueueSummary();
    $('syncModal').classList.add('open');
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  /* ---------- Init ---------- */
  populateSiteDropdown();
  loadState();
  bindEvents();
  renderAll();
  registerServiceWorker();
})();
