#!/usr/bin/env python3
"""
Refresh js/dcu-catalog.js by merging:
  1. Live Volta Prod DB STRON concentrators (Metabase DB 7 via METABASE_RAW_API_KEY)
  2. Planned site install packs from meter-install-proj/output/*/mapdata.json

Contains NO customer PII and NO SIM phone numbers (safe for public GitHub Pages).
"""
import json
import os
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INSTALL_PROJ = Path("/home/antigravity/ugorjin/meter-install-proj")
OUT_JS = ROOT / "js" / "dcu-catalog.js"

SITE_PACKS = [
    ("Adabu", "ADB", "Nasarawa", "ADB"),
    ("Betse", "BET", "Benue", "BET"),
    ("Lobi", "LOB", "Benue", "LOB"),
    ("Saminaka", "SMK", "Niger", "SMK_8DCU"),
    ("Udeni", "UDN", "Nasarawa", "UDN"),
    ("Uduo", "UDU", "Benue", "UDU"),
    ("Wuese", "WUE", "Benue", "WUE"),
]

STATE_FALLBACK = {
    "Abuja HQ": ("FCT", "ABJ"),
    "Utonkon": ("Benue", "UTK"),
}


def norm_imei(val):
    if not val:
        return ""
    s = "".join(ch for ch in str(val) if ch.isdigit())
    return s.lstrip("0") or s


def pad_conc(val):
    s = norm_imei(val)
    if not s:
        return ""
    return s.zfill(16) if len(s) == 15 else s


def query_metabase(db_id, sql):
    api_key = os.environ.get("METABASE_RAW_API_KEY", "")
    if not api_key:
        raise RuntimeError("METABASE_RAW_API_KEY not set")
    body = json.dumps({"database": db_id, "type": "native", "native": {"query": sql}}).encode()
    req = urllib.request.Request(
        "https://dashboard.pradopower.org/api/dataset",
        data=body,
        headers={"Content-Type": "application/json", "x-api-key": api_key},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        payload = json.loads(resp.read().decode())
    if "data" not in payload or payload.get("error"):
        raise RuntimeError(str(payload.get("error") or payload)[:300])
    cols = [c["name"] for c in payload["data"]["cols"]]
    return [dict(zip(cols, r)) for r in payload["data"]["rows"]]


def load_live_volta_dcus():
    sql = """
    WITH latest_probe AS (
      SELECT DISTINCT ON ("concentratorId")
        "concentratorId", "checkedAt", "stronOnline", "stronStatusAt", outcome, detail
      FROM concentrator_probes
      ORDER BY "concentratorId", "checkedAt" DESC
    ),
    mcounts AS (
      SELECT "gatewayRef", COUNT(*)::int AS bound_meters
      FROM meters
      WHERE "gatewayProvider"::text = 'STRON' AND "gatewayRef" IS NOT NULL
      GROUP BY 1
    )
    SELECT
      s.name AS site_name,
      s.code AS site_code,
      s.state AS site_state,
      svl."externalRef" AS conc_no,
      svl."externalName" AS external_name,
      svl.metadata->>'surveyDcu' AS survey_dcu,
      COALESCE(mc.bound_meters, 0) AS bound_meters,
      lp."stronOnline" AS stron_online,
      lp."stronStatusAt" AS stron_status_at,
      lp.outcome AS latest_outcome,
      lp."checkedAt" AS latest_check
    FROM site_vendor_links svl
    JOIN sites s ON s.id = svl."siteId"
    LEFT JOIN latest_probe lp ON lp."concentratorId" = svl."externalRef"
    LEFT JOIN mcounts mc ON mc."gatewayRef" = svl."externalRef"
    WHERE svl.provider::text = 'STRON' AND svl.kind::text = 'CONCENTRATOR'
    ORDER BY s.name, NULLIF(svl.metadata->>'surveyDcu', '')::int NULLS LAST, svl."externalRef"
    """
    return query_metabase(7, sql)


def load_planned_packs():
    packs = {}
    for site_name, code, state, folder in SITE_PACKS:
        p = INSTALL_PROJ / "output" / folder / "mapdata.json"
        if not p.exists():
            continue
        with p.open() as f:
            data = json.load(f)
        packs[site_name] = {
            "site": site_name,
            "code": code,
            "state": state,
            "dcus": data.get("dcus", []),
        }
    return packs


def build_catalog():
    planned = load_planned_packs()
    live_rows = []
    try:
        live_rows = load_live_volta_dcus()
    except Exception as exc:
        print(f"Warning: could not fetch live Volta DB ({exc}); using planned packs only.")

    sites_map = {}

    def ensure_site(name, code="", state=""):
        if name not in sites_map:
            fb_state, fb_code = STATE_FALLBACK.get(name, ("", ""))
            sites_map[name] = {
                "name": name,
                "code": code or fb_code or name[:3].upper(),
                "state": state or fb_state,
                "source": "planned",
                "dcus": [],
            }
        else:
            if code and not sites_map[name]["code"]:
                sites_map[name]["code"] = code
            if state and not sites_map[name]["state"]:
                sites_map[name]["state"] = state
        return sites_map[name]

    # Index planned DCUs by (site_name, dcu_num) and (site_name, norm_imei)
    planned_by_num = {}
    planned_by_imei = {}
    for site_name, pinfo in planned.items():
        ensure_site(site_name, pinfo["code"], pinfo["state"])
        for d in pinfo["dcus"]:
            dnum = int(d["dcu"]) if d.get("dcu") is not None else None
            if dnum is not None:
                planned_by_num[(site_name, dnum)] = d
            ni = norm_imei(d.get("conc_no"))
            if ni:
                planned_by_imei[(site_name, ni)] = d

    seen_site_dcu_nums = set()
    seen_imeis = set()

    # Add live Volta DB DCUs first (authoritative for live sites & swapped concentrators)
    for row in live_rows:
        site_name = row["site_name"]
        if site_name.startswith("Concentrator "):
            continue  # Skip unlinked placeholder sites from main site list

        pinfo = planned.get(site_name, {})
        site_entry = ensure_site(
            site_name,
            pinfo.get("code") or row.get("site_code") or "",
            row.get("site_state") or pinfo.get("state") or "",
        )
        site_entry["source"] = "live"

        dcu_num = int(row["survey_dcu"]) if row.get("survey_dcu") and str(row["survey_dcu"]).isdigit() else None
        conc_no = str(row["conc_no"] or "").strip()
        imei15 = norm_imei(conc_no)
        ext_name = str(row["external_name"] or "").strip()

        # Match planned pole metadata
        p_match = None
        if dcu_num is not None and (site_name, dcu_num) in planned_by_num:
            p_match = planned_by_num[(site_name, dcu_num)]
        elif imei15 and (site_name, imei15) in planned_by_imei:
            p_match = planned_by_imei[(site_name, imei15)]
            if dcu_num is None and p_match.get("dcu") is not None:
                dcu_num = int(p_match["dcu"])

        if dcu_num is not None:
            seen_site_dcu_nums.add((site_name, dcu_num))
        if imei15:
            seen_imeis.add(imei15)

        label = f"{site_name} DCU {dcu_num}" if dcu_num is not None else (ext_name or f"{site_name} DCU")
        planned_conc = norm_imei(p_match.get("conc_no")) if p_match else ""
        swapped_note = ""
        if planned_conc and imei15 and planned_conc != imei15:
            swapped_note = f"Swapped concentrator (plan had ...{planned_conc[-6:]}, live is ...{imei15[-6:]})"

        site_entry["dcus"].append({
            "id": f"{site_entry['code']}-DCU{dcu_num or 'X'}-{imei15[-5:] if imei15 else '00000'}",
            "siteName": site_name,
            "dcuNumber": dcu_num,
            "label": label,
            "portalName": ext_name or label,
            "concNo": conc_no,
            "imei": imei15,
            "mountPole": p_match.get("mount", "") if p_match else "",
            "plannedLat": round(float(p_match["lat"]), 6) if p_match and p_match.get("lat") is not None else None,
            "plannedLng": round(float(p_match["lon"]), 6) if p_match and p_match.get("lon") is not None else None,
            "plannedPoles": p_match.get("poles") if p_match else None,
            "plannedP90m": p_match.get("p90") if p_match else None,
            "plannedMeters": p_match.get("phase1") if p_match else None,
            "boundMeters": int(row.get("bound_meters") or 0),
            "stronOnline": row.get("stron_online"),
            "stronStatusAt": str(row.get("stron_status_at") or ""),
            "latestOutcome": str(row.get("latest_outcome") or ""),
            "source": "live",
            "notes": swapped_note,
        })

    # Add planned-only DCUs (e.g., Adabu, Lobi, Uduo, or unlinked planned DCUs)
    for site_name, pinfo in planned.items():
        site_entry = ensure_site(site_name, pinfo["code"], pinfo["state"])
        for d in pinfo["dcus"]:
            dcu_num = int(d["dcu"]) if d.get("dcu") is not None else None
            imei15 = norm_imei(d.get("conc_no"))
            if (site_name, dcu_num) in seen_site_dcu_nums or (imei15 and imei15 in seen_imeis):
                continue
            conc_no = pad_conc(imei15)
            # Infer portal-like default name if planned concentrator is in 862090/867951 EC600 batch
            portal_name = f"EC600-{imei15[-5:]}" if imei15 and (imei15.startswith("862090") or imei15.startswith("867951")) else f"{site_name} DCU {dcu_num}"
            site_entry["dcus"].append({
                "id": f"{site_entry['code']}-DCU{dcu_num or 'X'}-{imei15[-5:] if imei15 else 'PLAN'}",
                "siteName": site_name,
                "dcuNumber": dcu_num,
                "label": f"{site_name} DCU {dcu_num}",
                "portalName": portal_name if imei15 else f"{site_name} DCU {dcu_num} (Planned)",
                "concNo": conc_no,
                "imei": imei15,
                "mountPole": d.get("mount", ""),
                "plannedLat": round(float(d["lat"]), 6) if d.get("lat") is not None else None,
                "plannedLng": round(float(d["lon"]), 6) if d.get("lon") is not None else None,
                "plannedPoles": d.get("poles"),
                "plannedP90m": d.get("p90"),
                "plannedMeters": d.get("phase1"),
                "boundMeters": 0,
                "stronOnline": None,
                "stronStatusAt": "",
                "latestOutcome": "PLANNED",
                "source": "planned",
                "notes": "From install plan (not yet linked in Volta portal)" if imei15 else "Planned DCU — assign IMEI on site",
            })

    # Sort sites: live operational sites first (alphabetical), then planned sites (alphabetical)
    sites_list = sorted(
        sites_map.values(),
        key=lambda s: (0 if s["source"] == "live" and s["name"] != "Abuja HQ" else (1 if s["source"] == "planned" else 2), s["name"]),
    )
    for s in sites_list:
        s["dcus"].sort(key=lambda x: (x["dcuNumber"] is None, x["dcuNumber"] or 999, x["label"]))

    catalog = {
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sources": ["Volta Prod DB (site_vendor_links + concentrator_probes)", "meter-install-proj site packs"],
        "sites": sites_list,
    }

    OUT_JS.parent.mkdir(parents=True, exist_ok=True)
    OUT_JS.write_text(
        "// Auto-generated by scripts/refresh_catalog.py — DO NOT EDIT MANUALLY\n"
        "// Safe for public hosting: contains site/DCU technical metadata only (no PII or SIM numbers).\n"
        f"window.DCU_CATALOG = {json.dumps(catalog, indent=2)};\n",
        encoding="utf-8",
    )
    total_dcus = sum(len(s["dcus"]) for s in sites_list)
    print(f"Wrote {OUT_JS} with {len(sites_list)} sites and {total_dcus} DCUs:")
    for s in sites_list:
        print(f"  - {s['name']} ({s['code']}, {s['state']}, {s['source']}): {len(s['dcus'])} DCUs")


if __name__ == "__main__":
    build_catalog()
