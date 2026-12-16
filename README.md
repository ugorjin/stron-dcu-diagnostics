# STRON STC18-A Field Diagnostic Tool & Fleet Dashboard

Offline-first field diagnostic web app and fleet dashboard for troubleshooting **STRON STC18-A** Data Concentrator Units (DCUs) across Nigerian mini-grid sites.

- **Field Tool:** `index.html` (mobile-first, 5 tabs, installs to phone Home Screen via PWA Service Worker)
- **Fleet Dashboard:** `dashboard.html` (aggregates live Google Sheets submissions + fleet DCU catalog + JSON imports)

## Key Features

1. **Site → DCU Auto-Population (`js/dcu-catalog.js`)**
   - Pre-loaded with **9 sites & 45 DCUs** merged from Volta Prod DB (`site_vendor_links` + `concentrator_probes`) and `meter-install-proj` site packs (**Udeni, Saminaka, Betse, Wuese, Utonkon, Abuja HQ, Adabu, Lobi, Uduo** + Custom DCU fallback).
   - Selecting a DCU auto-fills Concentrator IMEI, Portal Name, Mount Pole ID, planned GPS coordinates, bound meter count, P90 reach radius, and latest portal online/relay status.
   - **DCU Name Inference (`StronDiag.parseDcuName`)** automatically identifies module families (`TSG-2G`, `EC600-*`, `stron-4G`, `Ethernet`), flags last-5-digit **Name vs. IMEI mismatches** (e.g., Betse DCU 6 `EC600-96633` vs `...26658`, Saminaka DCU 8 `EC600-56823` vs `...96823`), flags `Online · No Answer` units, and warns when P90 > 350 m.
2. **5-Tab Field Workflow**
   - **Tab 1 (Setup):** Site/DCU picker, Grid Power & Supply Hours check, one-tap pole GPS capture with Haversine distance delta vs. planned pole, J2 shield-can inspection with inline `STC18-A-V2.0` SVG guide, and 433 MHz physical mounting audit.
   - **Tab 2 (Mast & Backhaul):** Cellular Mast Survey + live **Module-vs-Mast Compatibility Engine** (`EC600U-EU` / `EC600M-EU` / `EC600U-CN` / `TSG-2G` against Nigerian MTN/Airtel/Glo/9mobile bands) — automatically switches to **Ethernet / Starlink / MiFi Troubleshooter** when `Ethernet` is selected.
   - **Tab 3 (LED & RF Wizard):** 5-step branching LED diagnostic wizard synthesizing an integrated Power + LED + Backhaul + Mounting + Poll action plan.
   - **Tab 4 (Poll & RF Log):** Meter-level poll logger with distance bands (`0-100m`, `100-200m`, `200-300m`, `300m+`), 8 compass sectors, TinySA/RTL-SDR noise/peak & live SNR calculation, and live reach progress bars.
   - **Tab 5 (Ref & Report):** Offline technical reference accordions, one-tap **Submit to Google Sheet** (with offline queue & auto-flush), **Copy WhatsApp Report**, **Download CSV**, and **Download JSON**.
3. **Fleet Diagnostics Dashboard (`dashboard.html`)**
   - Site health breakdown, 8-sector polar RF reach chart, distance-band reach bars, Fleet DCU status matrix (highlighting unvisited DCUs, faults, online-no-answer units, and IMEI mismatches), drill-down session modal, JSON multi-file import, and CSV export.

---

## Connect Google Sheets Backend (2-Minute Setup)

1. Create a new Google Sheet in Drive (e.g. **STRON DCU Field Diagnostics**).
2. Open **Extensions → Apps Script**, clear the starter code, and paste [`apps-script/Code.gs`](apps-script/Code.gs).
3. Click **Deploy → New deployment**:
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Authorize and copy the Web App URL (ending in `/exec`).
5. **Configure the app (two ways):**
   - **Per-device:** Click **Connect Sheet** in the top bar and paste the `/exec` URL (you can also click **Copy Pre-Configured Tech Link** to send a `?webhook=...` URL to field engineers).
   - **Built-in for everyone:** Paste the `/exec` URL into `DEFAULT_WEBHOOK_URL` in [`js/sheets-sync.js`](js/sheets-sync.js) and push to `main`.

### Optional: Query the Google Sheet in Metabase (`dashboard.pradopower.org`)
Run [`apps-script/bigquery_external_table.sql`](apps-script/bigquery_external_table.sql) in BigQuery (`Prado_BigQ`, Metabase DB 5) to mount the `Sessions` and `Polls` tabs as live External Tables — zero ETL required.

---

## Refreshing the Site & DCU Catalog

Whenever DCUs are swapped or new sites go live in Volta:

```bash
python3 scripts/refresh_catalog.py
git add js/dcu-catalog.js && git commit -m "Refresh DCU catalog" && git push
```

> **Privacy Note:** `js/dcu-catalog.js` contains only technical site/DCU/pole metadata (no customer names, no phone numbers, and no SIM numbers) so it is safe on public GitHub Pages.
