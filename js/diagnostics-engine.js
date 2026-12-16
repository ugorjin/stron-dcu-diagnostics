/**
 * STRON STC18-A Diagnostic Rules & DCU Name Inference Engine
 * Pure, zero-dependency JS shared by the Field Tool (index.html) and Dashboard (dashboard.html).
 */
(function (global) {
  'use strict';

  const MODULE_SPECS = {
    'EC600U-EU': {
      label: 'EC600U-EU (4G LTE Cat 1 + 2G Fallback)',
      short: 'EC600U-EU',
      tech: '4G + 2G',
      has2G: true,
      has4G: true,
      lteBands: ['B1', 'B3', 'B5', 'B7', 'B8', 'B20', 'B28', 'B38', 'B40', 'B41'],
      gsmBands: ['GSM 900', 'GSM 1800'],
      nigeriaVerdict: 'pass',
      summary: 'Best all-around fit for rural Nigeria (full MTN/Airtel/Glo LTE bands including B20/B28 + 2G fallback).'
    },
    'EC600M-EU': {
      label: 'EC600M-EU (4G Cat 1 bis ONLY — NO 2G)',
      short: 'EC600M-EU',
      tech: '4G Only',
      has2G: false,
      has4G: true,
      lteBands: ['B1', 'B3', 'B5', 'B7', 'B8', 'B20', 'B28', 'B38', 'B40', 'B41'],
      gsmBands: [],
      nigeriaVerdict: 'fail',
      summary: 'HIGH RISK: No 2G fallback. Goes permanently offline if 4G drops or local mast is 2G/3G-only.'
    },
    'EC600U-CN': {
      label: 'EC600U-CN / EC600N-CN (China Variant)',
      short: 'EC600U-CN',
      tech: '4G CN + 2G',
      has2G: true,
      has4G: true,
      lteBands: ['B1', 'B3', 'B5', 'B8', 'B34', 'B38', 'B39', 'B40', 'B41'],
      gsmBands: ['GSM 900', 'GSM 1800'],
      nigeriaVerdict: 'warn',
      summary: 'Missing B7, B20 (800 MHz), and B28 (700 MHz) — cannot use MTN/Glo rural low-band 4G.'
    },
    'EC600-Unverified': {
      label: 'EC600-xxxxx (Verify Shield Can)',
      short: 'EC600 (Check)',
      tech: '4G (Verify)',
      has2G: null,
      has4G: true,
      lteBands: ['B1', 'B3', 'B5', 'B7', 'B8', 'B20', 'B28', 'B38', 'B40', 'B41'],
      gsmBands: ['GSM 900', 'GSM 1800'],
      nigeriaVerdict: 'warn',
      summary: 'Portal name shows Quectel EC600 family. Disconnect AC (wait 60 s) and read shield can: EC600U-EU vs EC600M-EU vs EC600U-CN.'
    },
    'stron-4G': {
      label: 'stron-4G (Generic Label — Verify Shield)',
      short: 'stron-4G',
      tech: '4G (Verify)',
      has2G: null,
      has4G: true,
      lteBands: ['B1', 'B3', 'B5', 'B7', 'B8', 'B20', 'B28', 'B38', 'B40', 'B41'],
      gsmBands: ['GSM 900', 'GSM 1800'],
      nigeriaVerdict: 'warn',
      summary: 'Generic portal label. Open transparent J2 bay (AC OFF + 60 s wait) to verify exact chip on silver shield can.'
    },
    'TSG-2G': {
      label: 'TSG-2G (SIM800 / M26 / M66 — 2G GPRS Only)',
      short: 'TSG-2G',
      tech: '2G Only',
      has2G: true,
      has4G: false,
      lteBands: [],
      gsmBands: ['GSM 900', 'GSM 1800'],
      nigeriaVerdict: 'warn',
      summary: '2G GPRS only: 1–4 s+ latency, AMI timeouts, zombie TCP sessions, and queue saturation on >100 meters.'
    },
    'Ethernet': {
      label: 'Ethernet (RJ45 Plug-In Module / Starlink)',
      short: 'Ethernet',
      tech: 'Ethernet',
      has2G: false,
      has4G: false,
      lteBands: [],
      gsmBands: [],
      nigeriaVerdict: 'pass',
      summary: 'Wired RJ45 backhaul (Starlink or Wi-Fi Client Bridge). No cellular SIM dependency.'
    },
    'Unknown': {
      label: 'Unknown / Not Yet Inspected',
      short: 'Unknown',
      tech: 'Unknown',
      has2G: null,
      has4G: null,
      lteBands: [],
      gsmBands: [],
      nigeriaVerdict: 'warn',
      summary: 'Inspect the plug-in module on black 12-pin header J2 (after AC disconnect + 60 s capacitor discharge).'
    }
  };

  const ALL_BANDS = [
    { id: 'B1', label: 'B1 (2100)', tech: '4G', carriers: ['Airtel', '9mobile'] },
    { id: 'B3', label: 'B3 (1800)', tech: '4G', carriers: ['MTN', 'Airtel', 'Glo', '9mobile'] },
    { id: 'B7', label: 'B7 (2600)', tech: '4G', carriers: ['MTN', 'Airtel'] },
    { id: 'B8', label: 'B8 (900)', tech: '4G', carriers: ['MTN', 'Airtel', '9mobile'] },
    { id: 'B20', label: 'B20 (800 Rural)', tech: '4G', carriers: ['MTN'] },
    { id: 'B28', label: 'B28 (700 Rural)', tech: '4G', carriers: ['MTN', 'Glo'] },
    { id: 'B40', label: 'B40 (2300 TDD)', tech: '4G', carriers: ['MTN', 'Airtel'] },
    { id: 'GSM 900', label: 'GSM 900 (2G)', tech: '2G', carriers: ['MTN', 'Airtel', 'Glo', '9mobile'] },
    { id: 'GSM 1800', label: 'GSM 1800 (2G)', tech: '2G', carriers: ['MTN', 'Airtel', 'Glo', '9mobile'] }
  ];

  const CARRIER_BANDS = {
    MTN: 'LTE B3 (1800), B7 (2600), B8 (900), B20 (800 rural), B28 (700 rural); GSM 900/1800',
    Airtel: 'LTE B1 (2100), B3 (1800), B7 (2600), B8 (900); GSM 900/1800',
    Glo: 'LTE B3 (1800), B28 (700 rural); GSM 900/1800',
    '9mobile': 'LTE B1 (2100), B3 (1800), B8 (900); GSM 900/1800'
  };

  function digitsOnly(str) {
    return String(str || '').replace(/\D/g, '');
  }

  /**
   * Infer module family, serial suffix, IMEI/name mismatch, and hardware advisories
   * directly from the DCU Portal Name, IMEI/Concentrator No, and optional catalog entry.
   */
  function parseDcuName(portalName, imeiOrConc, catalogDcu) {
    const name = String(portalName || '').trim();
    const digits = digitsOnly(imeiOrConc);
    const imei15 = digits.replace(/^0+/, '');
    const flags = [];
    let inferredModule = 'Unknown';
    let moduleConfidence = 'low';
    let nameSuffix = '';
    let nameImeiMismatch = false;
    let imeiLast5 = imei15.length >= 5 ? imei15.slice(-5) : '';

    if (/^TSG[-_]?2G/i.test(name) || /SIM800|M26|M66/i.test(name)) {
      inferredModule = 'TSG-2G';
      moduleConfidence = 'high';
      const m = name.match(/(\d{5,6})$/);
      if (m) nameSuffix = m[1];
      flags.push({
        level: 'warn',
        code: 'MOD_2G_ONLY',
        text: 'Name indicates 2G GPRS-only module (TSG-2G). Expect 1–4 s+ latency, AMI timeouts, and queue saturation on large meter counts.'
      });
    } else if (/EC600U[-_]?EU/i.test(name)) {
      inferredModule = 'EC600U-EU';
      moduleConfidence = 'high';
    } else if (/EC600M[-_]?EU/i.test(name)) {
      inferredModule = 'EC600M-EU';
      moduleConfidence = 'high';
      flags.push({
        level: 'fail',
        code: 'MOD_NO_2G',
        text: 'EC600M-EU has NO 2G fallback — drops offline permanently if 4G disappears.'
      });
    } else if (/EC600[UN][-_]?CN/i.test(name)) {
      inferredModule = 'EC600U-CN';
      moduleConfidence = 'high';
      flags.push({
        level: 'warn',
        code: 'MOD_CN_BANDS',
        text: 'China EC600 variant lacks rural B7, B20 (800 MHz), and B28 (700 MHz) LTE bands.'
      });
    } else if (/^EC600[-_]/i.test(name) || /EC600/i.test(name)) {
      inferredModule = 'EC600-Unverified';
      moduleConfidence = 'medium';
      const m = name.match(/EC600[-_](\d{4,6})/i);
      if (m) {
        nameSuffix = m[1];
        if (imei15.length >= nameSuffix.length && !imei15.endsWith(nameSuffix)) {
          nameImeiMismatch = true;
          flags.push({
            level: 'warn',
            code: 'NAME_IMEI_MISMATCH',
            text: `Portal name suffix (${nameSuffix}) does NOT match IMEI last ${nameSuffix.length} digits (...${imei15.slice(-nameSuffix.length)}). Verify physical DCU sticker and portal binding.`
          });
        }
      }
      flags.push({
        level: 'info',
        code: 'VERIFY_EC600_VARIANT',
        text: 'EC600 family detected from name — inspect silver shield can on J2 plug-in board to confirm EC600U-EU vs EC600M-EU vs EC600U-CN.'
      });
    } else if (/stron[-_]?4g/i.test(name)) {
      inferredModule = 'stron-4G';
      moduleConfidence = 'medium';
      flags.push({
        level: 'info',
        code: 'VERIFY_STRON_4G',
        text: 'Generic "stron-4G" portal label — check shield can inside J2 bay to identify exact modem variant.'
      });
    } else if (/eth|ethernet|starlink|rj45/i.test(name)) {
      inferredModule = 'Ethernet';
      moduleConfidence = 'high';
    } else if (imei15 && (imei15.startsWith('862090') || imei15.startsWith('867951'))) {
      inferredModule = 'EC600-Unverified';
      moduleConfidence = 'low';
      flags.push({
        level: 'info',
        code: 'IMEI_BATCH_EC600',
        text: `IMEI prefix ${imei15.slice(0, 6)} matches Quectel EC600 batch — verify exact chip on silver shield can.`
      });
    }

    // Catalog-derived fleet intelligence flags
    if (catalogDcu) {
      if (catalogDcu.stronOnline === true && catalogDcu.latestOutcome === 'NO_ANSWER') {
        flags.push({
          level: 'fail',
          code: 'ONLINE_NOT_RELAYING',
          text: `Portal shows ONLINE with ${catalogDcu.boundMeters || 0} bound meters, but latest check got NO meter answer — suspect frozen RF stage, broken internal RG316 pigtail, site power OFF, or failed meter sync.`
        });
      } else if (catalogDcu.stronOnline === false && catalogDcu.source === 'live') {
        const lastDate = catalogDcu.stronStatusAt ? catalogDcu.stronStatusAt.slice(0, 10) : 'unknown date';
        flags.push({
          level: 'warn',
          code: 'PORTAL_OFFLINE',
          text: `DCU currently OFFLINE in portal (last seen ${lastDate}). Check AC power first, then inspect J2 cellular module & mast signal.`
        });
      }
      if (catalogDcu.plannedP90m && catalogDcu.plannedP90m > 350) {
        flags.push({
          level: 'warn',
          code: 'P90_RANGE_HIGH',
          text: `Planned P90 pole distance is ${catalogDcu.plannedP90m} m (>350 m obstructed 433 MHz limit). Expect edge-meter dropouts without standoff + 5.8 dBi omni or Yagi.`
        });
      }
      if (catalogDcu.notes && /swapped/i.test(catalogDcu.notes)) {
        flags.push({
          level: 'info',
          code: 'SWAPPED_UNIT',
          text: catalogDcu.notes
        });
      }
    }

    return {
      inferredModule,
      moduleConfidence,
      nameSuffix,
      imeiLast5,
      nameImeiMismatch,
      flags
    };
  }

  /**
   * Great-circle distance in meters between two WGS84 coordinates.
   */
  function haversineMeters(lat1, lng1, lat2, lng2) {
    const a1 = parseFloat(lat1), o1 = parseFloat(lng1);
    const a2 = parseFloat(lat2), o2 = parseFloat(lng2);
    if (![a1, o1, a2, o2].every(Number.isFinite)) return null;
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(a2 - a1);
    const dLng = toRad(o2 - o1);
    const s =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(a1)) * Math.cos(toRad(a2)) * Math.sin(dLng / 2) ** 2;
    return Math.round(2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s)));
  }

  /**
   * Field Mast Survey signal assessment (NetMonster thresholds).
   */
  function getSignalQuality(rsrpVal, sinrVal, tech) {
    const rsrp = parseFloat(rsrpVal);
    const sinr = sinrVal === '' || sinrVal === null || sinrVal === undefined ? null : parseFloat(sinrVal);
    const is2G = tech === '2G GSM/EDGE Only';

    if (tech === 'No Signal') {
      return {
        level: 'fail',
        label: 'No Signal',
        advice: 'No usable cellular signal at pole. Switch carrier SIM, elevate directional 4G Yagi, or move DCU to Ethernet + Starlink.'
      };
    }

    if (is2G) {
      if (rsrp > -85) {
        return { level: 'pass', label: 'Strong 2G', advice: '2G RSSI > -85 dBm is strong for voice/GPRS, though 2G data still suffers 1–4 s latency.' };
      }
      if (rsrp >= -98) {
        return { level: 'warn', label: 'Marginal 2G', advice: '2G RSSI between -85 and -98 dBm: expect frequent GPRS packet retries and timeouts.' };
      }
      return { level: 'fail', label: 'Weak 2G', advice: '2G RSSI < -98 dBm: unusable for reliable AMI polling. Try another carrier or Starlink + Ethernet.' };
    }

    // 4G LTE / 3G thresholds
    const rsrpFail = rsrp < -112;
    const sinrFail = sinr !== null && Number.isFinite(sinr) && sinr < 0;
    const rsrpPass = rsrp > -95;
    const sinrPass = sinr === null || !Number.isFinite(sinr) || sinr > 5;

    if (rsrpFail || sinrFail) {
      return {
        level: 'fail',
        label: 'Fail (Weak / Noisy)',
        advice: 'RSRP < -112 dBm or SINR < 0 dB. Switch carrier SIM, mount high-gain 698–2700 MHz directional 4G Yagi/LPDA on 1.5–5 m LMR-240, or convert DCU to Ethernet + Starlink.'
      };
    }
    if (rsrpPass && sinrPass) {
      return {
        level: 'pass',
        label: 'Pass (Strong)',
        advice: 'RSRP > -95 dBm and healthy SINR — stock/external 4G antenna is sufficient for stable backhaul.'
      };
    }
    return {
      level: 'warn',
      label: 'Marginal',
      advice: 'RSRP -95 to -112 dBm or SINR 0–5 dB. Add an outdoor directional 698–2700 MHz 4G Yagi/LPDA on LMR-240 coax (spaced >= 0.5–1 m from 433 MHz antenna).'
    };
  }

  /**
   * Module-vs-Mast Compatibility Engine (Tab 2 Cellular Mode).
   */
  function evaluateCompatibility(moduleType, mast) {
    const spec = MODULE_SPECS[moduleType] || MODULE_SPECS.Unknown;
    const issues = [];
    const recommendations = [];
    let verdict = 'pass';

    const elevate = (lvl) => {
      const rank = { pass: 0, warn: 1, fail: 2 };
      if (rank[lvl] > rank[verdict]) verdict = lvl;
    };

    const tech = mast.tech || '4G LTE';
    const bands = Array.isArray(mast.bands) ? mast.bands : [];
    const sig = getSignalQuality(mast.rsrp, mast.sinr, tech);

    if (sig.level === 'fail') {
      elevate('fail');
      issues.push(`Signal quality FAIL (${mast.rsrp} dBm${mast.sinr !== '' ? `, SINR ${mast.sinr} dB` : ''}).`);
      recommendations.push(sig.advice);
    } else if (sig.level === 'warn') {
      elevate('warn');
      issues.push(`Signal quality MARGINAL (${mast.rsrp} dBm${mast.sinr !== '' ? `, SINR ${mast.sinr} dB` : ''}).`);
      recommendations.push(sig.advice);
    }

    // 1. EC600M-EU 4G-only trap
    if (moduleType === 'EC600M-EU') {
      if (tech === '2G GSM/EDGE Only' || tech === '3G UMTS Only') {
        elevate('fail');
        issues.push(`INCOMPATIBLE: EC600M-EU is 4G LTE-only (no 2G/3G fallback), but pole mast only offers ${tech}.`);
        recommendations.push('Replace J2 module with EC600U-EU (4G + 2G fallback), switch SIM to a carrier with 4G at this pole, or use Ethernet + Starlink.');
      } else if (mast.dropsTo2g3g) {
        elevate('fail');
        issues.push('HIGH RISK: EC600M-EU has NO 2G fallback and this pole drops to 2G/3G during congestion/power cycles — DCU will lock offline.');
        recommendations.push('Swap module to EC600U-EU or add directional 4G Yagi to hold stable LTE.');
      }
    }

    // 2. EC600U-CN missing rural low-band 4G (B7, B20, B28)
    if (moduleType === 'EC600U-CN') {
      const lteSelected = bands.filter((b) => !b.startsWith('GSM'));
      const missing = lteSelected.filter((b) => !spec.lteBands.includes(b));
      const supported = lteSelected.filter((b) => spec.lteBands.includes(b));
      if (lteSelected.length > 0 && supported.length === 0) {
        elevate('fail');
        issues.push(`BAND MISMATCH: EC600U-CN does NOT support observed LTE band(s) (${missing.join(', ')}).`);
        recommendations.push('Replace with EC600U-EU (supports B7/B20/B28) or switch SIM to a carrier running B3/B1/B8 here.');
      } else if (missing.length > 0) {
        elevate('warn');
        issues.push(`Partial band loss: EC600U-CN cannot use ${missing.join(', ')} (only ${supported.join(', ')} supported).`);
        recommendations.push('Prefer EC600U-EU for rural low-band 700/800 MHz penetration.');
      }
    }

    // 3. TSG-2G limitations
    if (moduleType === 'TSG-2G') {
      if (tech === '3G UMTS Only') {
        elevate('fail');
        issues.push('INCOMPATIBLE: TSG-2G is 2G GSM/GPRS only — cannot attach to a 3G-only mast.');
      } else {
        elevate('warn');
        issues.push('TSG-2G runs on 2G GPRS only (1–4 s+ latency). Large meter fleets (>100 meters) suffer AMI timeouts and zombie TCP sessions.');
        recommendations.push('Plan upgrade to EC600U-EU 4G module (or Ethernet + Starlink) — 4G LTE is available on MTN/Airtel/Glo in most sites.');
      }
    }

    // 4. 3G-only mast check for EC600 series (4G + 2G ONLY — no 3G UMTS radio!)
    if (tech === '3G UMTS Only' && moduleType !== 'EC600M-EU' && moduleType !== 'TSG-2G') {
      elevate('warn');
      issues.push('EC600-series modules are 4G LTE + 2G GSM only (NO 3G UMTS radio). Confirm whether 2G GSM 900/1800 is actually present at this mast.');
      recommendations.push('Force phone to 2G-only in NetMonster to confirm GSM 900/1800 coverage, or test another Nigerian carrier for 4G.');
    }

    // 5. Weak signal uplink TX leakage into unshielded 433 MHz daughterboard
    const rsrpNum = parseFloat(mast.rsrp);
    if (Number.isFinite(rsrpNum) && rsrpNum <= -108 && tech !== 'No Signal') {
      elevate(rsrpNum < -112 ? 'fail' : 'warn');
      issues.push(`Weak cellular signal (${rsrpNum} dBm) drives high modem TX power bursts that can leak RF noise into the unshielded 433 MHz daughterboard.`);
      recommendations.push('Add an external directional 698–2700 MHz 4G Yagi/LPDA on 1.5–5 m LMR-240 coax spaced >= 0.5–1 m from the 433 MHz antenna.');
    }

    // 6. Unverified EC600 / stron-4G
    if (moduleType === 'EC600-Unverified' || moduleType === 'stron-4G' || moduleType === 'Unknown') {
      elevate('warn');
      issues.push('Exact cellular chip not yet confirmed from shield can.');
      if (tech === '2G GSM/EDGE Only' || mast.dropsTo2g3g) {
        issues.push('If this board turns out to be EC600M-EU (no 2G), it will stay permanently offline at this pole.');
      }
      recommendations.push('Cut 230 V AC, wait >= 60 s, open transparent J2 bay, and record laser-etched chip ID (EC600U-EU vs EC600M-EU vs EC600U-CN).');
    }

    if (issues.length === 0) {
      issues.push(`${spec.short} is fully compatible with observed ${mast.carrier || 'carrier'} ${tech} mast parameters.`);
      recommendations.push('Backhaul layer looks solid — focus troubleshooting on 433 MHz RF path, power schedule, and LED poll sequence.');
    }

    return {
      verdict,
      signal: sig,
      spec,
      issues,
      recommendations
    };
  }

  /**
   * Ethernet / Starlink / MiFi Troubleshooter assessment (Tab 2 Ethernet Mode).
   */
  function evaluateEthernet(eth) {
    const e = eth || {};
    const actions = [];
    let verdict = 'pass';

    if (!e.laptopOk) {
      verdict = 'fail';
      actions.push('Verify live Internet on the Ethernet drop with a laptop first (confirm DHCP IP, gateway ping, and DNS).');
    }
    if (!e.subnetMatched) {
      verdict = verdict === 'fail' ? 'fail' : 'warn';
      actions.push('Static IP Trap: STRON Ethernet DCUs often hold a static 192.168.1.x address (matching Starlink 192.168.1.1). Change MiFi/router LAN IP from 192.168.8.1 / 0.1 to 192.168.1.1.');
    }
    if (!e.lanOnly) {
      verdict = verdict === 'fail' ? 'fail' : 'warn';
      actions.push('Force MiFi/router RJ45 port from WAN/Auto to LAN Only mode with DHCP enabled.');
    }
    if (!e.unmanagedSwitch) {
      actions.push('If Link LED stays dark on MiFi/CPE, insert an unmanaged 5-port 10/100 switch in between to bypass auto-negotiation mismatch.');
    }
    if (!e.acPower) {
      verdict = verdict === 'fail' ? 'fail' : 'warn';
      actions.push('Keep MiFi / Wi-Fi client bridge on continuous AC power so battery sleep does not kill the RJ45 port.');
    }
    if (e.starlinkOk && e.laptopOk && e.subnetMatched && e.lanOnly && e.acPower) {
      verdict = 'pass';
      actions.push('Ethernet checklist passed. If still offline on MiFi, verify the SIM carrier APN/firewall is not blocking STRON AMI TCP ports. For remote poles (30–300+ m from Starlink), use TP-Link CPE210 (2.4 GHz Client Mode) with split 2.4/5 GHz SSIDs.');
    }

    return {
      verdict,
      actions
    };
  }

  function isPollReached(result) {
    return result === 'Cleared / Success' || result === 'Confirmed Active' || result === 'Still Tamper';
  }

  /**
   * Synthesize final integrated diagnosis across Power/Grid, LED Wizard, Mast/Ethernet,
   * 433 MHz Mounting, Name/IMEI checks, and Poll Log metrics.
   */
  function getFinalDiagnosis(session) {
    const s = session || {};
    const setup = s.setup || {};
    const mount = s.mount || {};
    const mast = s.mast || {};
    const eth = s.eth || {};
    const wiz = s.wizard || {};
    const polls = Array.isArray(s.polls) ? s.polls : [];

    const rootCauses = [];
    const actions = [];
    let severity = 'pass'; // pass | warn | fail

    const setSev = (lvl) => {
      const rank = { pass: 0, warn: 1, fail: 2 };
      if (rank[lvl] > rank[severity]) severity = lvl;
    };

    // 0. Site Grid Power Check (from meter-app-cloud cross-session probe finding)
    if (setup.gridPower === 'OFF') {
      setSev('fail');
      rootCauses.push('Mini-grid / feeder AC power is OFF during visit — meters cannot reply while unpowered (explains site-wide simultaneous drops).');
      actions.push('Re-test RF polls and commissioning only while the mini-grid supply is ON; log site supply schedule.');
    } else if (setup.gridPower === 'LOW_VOLTAGE') {
      setSev('warn');
      rootCauses.push('Low AC supply voltage (<180 V) — STC18-A PSU may sag during 20 dBm 433 MHz TX bursts.');
      actions.push('Measure AC voltage at DCU terminals under load (must stay 160–300 V AC) and inspect 400 V primary caps.');
    }

    // 1. LED Wizard branching diagnosis
    let headline = 'Run LED & RF Wizard to isolate fault';
    if (wiz.powerLed === 'off') {
      setSev('fail');
      headline = 'No Power at STC18-A (AC Feed / MCB / Internal PSU Fault)';
      rootCauses.push('Power LED is OFF — no 160–300 V AC reaching mainboard or blown internal SMPS.');
      actions.push('Verify pole MCB/fuse and 230 V AC input. If AC is present at terminals, swap DCU and inspect internal 400 V caps/fuse.');
    } else if (wiz.powerLed === 'dim') {
      setSev('warn');
      headline = 'Unstable Power Supply / Voltage Sag on Transmit';
      rootCauses.push('Power LED dims or flickers during TX bursts — voltage sag or failing PSU capacitors.');
      actions.push('Check AC feed connections, tighten neutral/live lugs, and test on known-good 230 V supply.');
    } else if (wiz.powerLed === 'steady_yellow') {
      if (wiz.onlineLed === 'off_flicker' || wiz.gprsBox === 'rapid_stuck' || wiz.gprsBox === 'off') {
        setSev('fail');
        headline = setup.moduleType === 'Ethernet'
          ? 'Backhaul Offline — Ethernet / Starlink / Subnet Fault'
          : 'Cellular Backhaul Offline — Modem, SIM, or Mast Compatibility Fault';
        if (setup.moduleType === 'Ethernet') {
          rootCauses.push('DCU powered on but ON-line LED is off/flickering on Ethernet backhaul.');
          actions.push(...evaluateEthernet(eth).actions);
        } else {
          const comp = evaluateCompatibility(setup.moduleType, mast);
          rootCauses.push(
            wiz.gprsBox === 'off'
              ? 'Plug-in SIM/Modem Module Net LED is OFF — J2 cellular cartridge may be unseated or failed.'
              : wiz.gprsBox === 'slow_blink' && wiz.onlineLed === 'off_flicker'
              ? 'SIM/Modem Module Net LED blinks slowly (attached to mobile network), but Front Panel ON-line LED is OFF — SIM is out of data, wrong APN, or STRON AMI server unreachable.'
              : 'DCU powered on but failed cellular attach / AMI TCP session (ON-line LED off or SIM/Modem Module Net LED stuck rapid-blinking >1 min).'
          );
          if (comp.issues.length) rootCauses.push(...comp.issues);
          actions.push('Verify SIM active data bundle & APN, reseat 12-pin J2 module (AC OFF + 60 s wait), and test SIM in phone with NetMonster at pole.');
          actions.push(...comp.recommendations);
        }
      } else if (wiz.onlineLed === 'steady_green') {
        if (wiz.gprsRx === 'no_flash') {
          setSev('fail');
          headline = 'Server Command Not Reaching DCU (Zombie TCP / Portal Binding)';
          rootCauses.push('ON-line LED is Steady Green, but Gprs LED never flashes Green on manual read — zombie TCP session, wrong concentrator binding, or AMI server queue stall.');
          actions.push('Power-cycle STC18-A (disconnect AC 30 s) to clear zombie TCP socket; confirm concentrator IMEI in Volta/STRON portal matches physical unit.');
        } else if (wiz.gprsRx === 'flashes_green') {
          if (wiz.rfLed === 'flashes_red' || wiz.rfLed === 'no_flash') {
            setSev('fail');
            headline = wiz.rfLed === 'no_flash'
              ? '433 MHz RF Stage Frozen or Unbound Meter Table'
              : '433 MHz RF Downlink Failure (Antenna / RG316 Pigtail / Choked Pole / Sleeping Meter)';
            if (wiz.rfLed === 'no_flash') {
              rootCauses.push('DCU receives AMI command (Gprs Green) but RF LED never triggers — frozen 433 MHz daughterboard or meter not bound in concentrator.');
              actions.push('Run "Set / refresh bound meters" in STRON portal and power-cycle DCU to clear frozen RF queue; if RF LED still stays dead on a 0–50 m meter, swap STC18-A.');
            } else {
              rootCauses.push('DCU transmits 433 MHz poll but meter fails to answer (RF LED flashes RED).');
              actions.push('Test a meter <50 m line-of-sight first. If <50 m meters fail: cut AC, wait 60 s, bench-test internal RG316 pigtail (center-center 0Ω, shield-shield 0Ω, center-shield OL) and check outer N-Female for moisture/looseness.');
              actions.push('Test CIU wake-up on a nearby failing meter: if DCU reads it right after CIU wakes the pole, link margin sits below Wake-on-Radio threshold (+10–15 dB standoff recovery needed).');
            }
          } else if (wiz.rfLed === 'flashes_green') {
            if (wiz.portalOut === 'success') {
              headline = 'DCU End-to-End Poll Healthy (Gprs RX -> RF Green -> Data Blue -> Gprs TX)';
              actions.push('Continue logging outer-ring meters (100–350 m+) in Tab 4 to map weak sectors or 2G timeout boundaries.');
            } else if (wiz.portalOut === 'tamper_error') {
              setSev('warn');
              headline = 'RF & Backhaul Healthy — Meter in Tamper / App Token Error';
              rootCauses.push('Both cellular backhaul and 433 MHz RF succeeded (RF Green), so link hardware is healthy; meter remains in Tamper or rejected token.');
              actions.push('Generate and send a fresh Clear-Tamper token (or key in via CIU) and retry commissioning.');
            } else if (wiz.portalOut === 'timeout_uncleared') {
              setSev('warn');
              headline = 'RF Succeeded at Pole, But AMI Reply Timed Out (2G Latency / Backhaul Drop)';
              rootCauses.push('RF LED flashed Green (meter answered DCU), yet portal timed out / uncleared — indicates high backhaul latency (2G GPRS) or dropped uplink TX.');
              actions.push('Check Gprs Red TX flash timing; if on TSG-2G or marginal RSRP, upgrade to EC600U-EU 4G or directional 4G Yagi.');
            } else {
              headline = 'RF Stage Healthy — Complete Step 5 (Portal Outcome)';
            }
          } else {
            headline = 'Gprs RX Confirmed — Complete Step 4 (Watch RF LED)';
          }
        } else {
          headline = 'Backhaul Online — Trigger Manual Read & Watch Gprs LED (Step 3)';
        }
      } else {
        headline = 'Power OK — Complete Step 2 (SIM Module Left/Right & ON-line LED)';
      }

      // Check Left LED (Mode) on 4G modules: Net slow blink + Mode OFF confirms 2G fallback!
      if (
        setup.moduleType !== 'Ethernet' &&
        setup.moduleType !== 'TSG-2G' &&
        wiz.gprsBox === 'slow_blink' &&
        wiz.modeLed === 'off_2g_unreg'
      ) {
        if (severity === 'pass') setSev('warn');
        rootCauses.push('SIM Module Right LED (Net) blinks slowly while Left LED (Mode) is OFF — modem has fallen back to slow 2G GSM/GPRS instead of 4G LTE.');
        actions.push('Check 4G bands on NetMonster (if EC600U-CN, it misses B7/B20/B28) or add a directional 698–2700 MHz 4G Yagi to hold stable LTE.');
      }
    }

    // 2. Physical 433 MHz Mounting penalties
    const mountIssues = [];
    if (!mount.standoff) {
      mountIssues.push('No 40–50 cm standoff bracket (concrete rebar shadowing costs 10–15 dB).');
    }
    if (!mount.clearNest) {
      mountIssues.push('Antenna still near/inside meter boxes & coiled AC service drops (detuning + 50 Hz noise).');
    }
    if (mount.coaxType === 'RG58' && parseFloat(mount.coaxLength || 0) > 2) {
      mountIssues.push(`RG58 coax (${mount.coaxLength} m) has ~2x loss vs LMR-240 — replace with 50-ohm LMR-240.`);
    }
    if (mount.coaxType === 'RG6_75ohm') {
      setSev('fail');
      mountIssues.push('WRONG COAX: 75-ohm TV coax (RG6) causes impedance mismatch & high VSWR — replace immediately with 50-ohm LMR-240.');
    }
    if (mount.antennaLength === 'wrong_band') {
      setSev('fail');
      mountIssues.push('WRONG ANTENNA (Wi-Fi/GPRS stub on 433 MHz port) — high VSWR can permanently damage PA! Fit 433 MHz antenna immediately.');
    }
    if (mountIssues.length) {
      if (severity === 'pass') setSev('warn');
      rootCauses.push(...mountIssues);
      if (!mount.standoff || !mount.clearNest) {
        actions.push('Move 433 MHz antenna onto a 40–50 cm galvanized standoff >= 1–1.5 m below live conductors, clear of meter boxes/coiled drops (+10–15 dB). Upgrade 44 cm rod to 80 cm (~5.8 dBi) fiberglass omni on LMR-240 + 90 V GDT arrestor.');
      }
    }

    // 3. Backhaul compatibility summary if cellular
    if (setup.moduleType !== 'Ethernet') {
      const comp = evaluateCompatibility(setup.moduleType, mast);
      if (comp.verdict === 'fail' && severity !== 'fail') {
        setSev('fail');
      } else if (comp.verdict === 'warn' && severity === 'pass') {
        setSev('warn');
      }
    }

    // 4. Poll log analytics (Still Tamper counts as RF reached!)
    let pollStats = {
      total: polls.length,
      passed: 0,
      tamper: 0,
      failed: 0,
      rate: null,
      closeTotal: 0,
      closePassed: 0,
      closeRate: null,
      avgNoise: null,
      avgSnr: null
    };
    if (polls.length > 0) {
      const reached = polls.filter((p) => isPollReached(p.result));
      pollStats.passed = reached.length;
      pollStats.tamper = polls.filter((p) => p.result === 'Still Tamper').length;
      pollStats.failed = polls.length - reached.length;
      pollStats.rate = Math.round((reached.length / polls.length) * 100);
      const close = polls.filter((p) => p.dist === '0-100m');
      pollStats.closeTotal = close.length;
      pollStats.closePassed = close.filter((p) => isPollReached(p.result)).length;
      if (close.length > 0) {
        pollStats.closeRate = Math.round((pollStats.closePassed / close.length) * 100);
        if (pollStats.closeRate < 70) {
          setSev('fail');
          rootCauses.push(`Poor close-range RF reach: only ${pollStats.closePassed}/${close.length} (${pollStats.closeRate}%) answered inside 0–100 m — strong indicator of damaged RG316 pigtail, choked DCU antenna, or weak PA.`);
        }
      }
      const noises = polls.map((p) => parseFloat(p.noise)).filter(Number.isFinite);
      const snrs = polls.map((p) => parseFloat(p.snr)).filter(Number.isFinite);
      if (noises.length) {
        pollStats.avgNoise = +(noises.reduce((a, b) => a + b, 0) / noises.length).toFixed(1);
        if (pollStats.avgNoise >= -95) {
          setSev('warn');
          rootCauses.push(`High 433 MHz noise floor (${pollStats.avgNoise} dBm >= -95 dBm) — heavy inverter/MPPT or AC cable interference.`);
        }
      }
      if (snrs.length) {
        pollStats.avgSnr = +(snrs.reduce((a, b) => a + b, 0) / snrs.length).toFixed(1);
      }
    }

    const uniq = (arr) => [...new Set(arr.filter(Boolean))];

    return {
      severity,
      headline,
      rootCauses: uniq(rootCauses),
      actions: uniq(actions),
      pollStats
    };
  }

  /**
   * Generate a concise, field-ready WhatsApp plain-text report.
   */
  function formatWhatsAppReport(session, diag) {
    const s = session || {};
    const u = s.setup || {};
    const m = s.mount || {};
    const mast = s.mast || {};
    const d = diag || getFinalDiagnosis(s);
    const parsed = parseDcuName(u.dcuName, u.imei);
    const lines = [
      `*STRON STC18-A FIELD DIAGNOSTIC REPORT*`,
      `Site: ${u.siteName || '—'} (${u.siteState || '—'})`,
      `DCU: ${u.dcuLabel || u.dcuName || '—'} | Portal: ${u.dcuName || '—'}`,
      `IMEI/Conc: ${u.imei || '—'}${parsed.nameImeiMismatch ? ' [NAME/IMEI MISMATCH!]' : ''}`,
      `Pole: ${u.mountPole || '—'} | GPS: ${u.lat && u.lng ? `${u.lat}, ${u.lng}` : 'Not captured'}`,
      `Tech: ${u.techName || '—'} | Time: ${u.dateTime || '—'}`,
      `Grid Power: ${u.gridPower || '—'}${u.supplyHours ? ` (${u.supplyHours})` : ''}`,
      ``,
      `*HARDWARE & BACKHAUL*`,
      `Module: ${u.moduleType || 'Unknown'}${u.chipText ? ` | Shield: ${u.chipText}` : ''}`,
      u.moduleType === 'Ethernet'
        ? `Ethernet: Starlink=${s.eth?.starlinkOk ? 'OK' : 'No'}, Laptop=${s.eth?.laptopOk ? 'OK' : 'No'}, 192.168.1.x=${s.eth?.subnetMatched ? 'Yes' : 'No'}, LAN-Only=${s.eth?.lanOnly ? 'Yes' : 'No'}`
        : `Mast (${mast.carrier || '—'}): ${mast.tech || '—'} | Bands: ${(mast.bands || []).join(', ') || 'None'} | RSRP: ${mast.rsrp} dBm${mast.sinr !== '' ? ` | SINR: ${mast.sinr} dB` : ''}`,
      `433 MHz Mount: ${m.antennaLength || '—'} | Coax: ${m.coaxType || '—'}${m.coaxLength ? ` (${m.coaxLength}m)` : ''} | Standoff: ${m.standoff ? 'Yes' : 'No'} | Clear of Nest: ${m.clearNest ? 'Yes' : 'No'}`,
      ``,
      `*LED WIZARD & DIAGNOSIS [${d.severity.toUpperCase()}]*`,
      `Verdict: ${d.headline}`,
      ...(d.rootCauses.length ? [`Causes:`, ...d.rootCauses.map((c) => `- ${c}`)] : []),
      ...(d.actions.length ? [`Actions:`, ...d.actions.map((a) => `-> ${a}`)] : []),
    ];

    if (d.pollStats.total > 0) {
      lines.push(
        ``,
        `*METER POLL SUMMARY*`,
        `RF Reached: ${d.pollStats.passed}/${d.pollStats.total} (${d.pollStats.rate}%)` +
          (d.pollStats.tamper ? ` (incl. ${d.pollStats.tamper} Still Tamper)` : '') +
          (d.pollStats.closeTotal ? ` | 0-100m: ${d.pollStats.closePassed}/${d.pollStats.closeTotal} (${d.pollStats.closeRate}%)` : '') +
          (d.pollStats.avgNoise !== null ? ` | Avg Noise: ${d.pollStats.avgNoise} dBm` : '') +
          (d.pollStats.avgSnr !== null ? ` | Avg SNR: ${d.pollStats.avgSnr} dB` : '')
      );
      (s.polls || []).forEach((p) => {
        const rf = p.peak ? ` (Pk ${p.peak}dBm${p.snr ? `, SNR ${p.snr}dB` : ''})` : '';
        lines.push(`- ${p.meter} [${p.dist} ${p.sector}]: ${p.led} => ${p.result}${rf}`);
      });
    }

    if (u.fieldNotes) {
      lines.push(``, `*NOTES*: ${u.fieldNotes}`);
    }
    return lines.join('\n');
  }

  global.StronDiag = {
    MODULE_SPECS,
    ALL_BANDS,
    CARRIER_BANDS,
    digitsOnly,
    parseDcuName,
    haversineMeters,
    getSignalQuality,
    evaluateCompatibility,
    evaluateEthernet,
    isPollReached,
    getFinalDiagnosis,
    formatWhatsAppReport
  };
})(window);
