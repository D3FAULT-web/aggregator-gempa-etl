"""
Mengekspor snapshot JSON lengkap dari PostgreSQL lokal (Docker) + hasil benchmark nyata
di docs/charts/benchmark.csv ke dashboard/src/data/etl_snapshot.json untuk Vercel.

Jalankan setelah Notebook 04 & 05 selesai:
    python scripts/export_snapshot.py
"""
import json
import os
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import psycopg2

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from src.bench import build_dashboard_benchmark_rows, get_hardware_specs
from src.extract_worker import parse_bmkg_json, parse_gdacs_xml
from src.load_worker import get_pg_config
from src.replay import load_raw_messages
from src.transform_worker import haversine_km, match_score, transform_record

SEV_CODE = {"rendah": 0, "sedang": 1, "tinggi": 2}
GDACS_PREFIX_TO_TYPE = {
    "EQ": "gempa",
    "FL": "banjir",
    "TC": "siklon",
    "VO": "gunung_api",
    "DR": "kekeringan",
    "WF": "kebakaran_hutan",
}


def _infer_event_type(reports: list[dict]) -> str:
    for r in reports:
        if r["source"] == "gdacs" and "_" in r["source_id"]:
            prefix = r["source_id"].split("_", 1)[0].upper()
            return GDACS_PREFIX_TO_TYPE.get(prefix, "gempa")
    return "gempa"


def _short_raw(rec: dict, limit: int = 14) -> dict:
    """Payload mentah dipangkas agar muat di dashboard (nilai panjang dipotong, tanpa mengubah isi)."""
    out = {}
    for k, v in list(rec.items())[:limit]:
        if isinstance(v, (dict, list)):
            v = json.dumps(v, ensure_ascii=False)
        if isinstance(v, str) and len(v) > 140:
            v = v[:140] + "..."
        out[k] = v
    return out


def _build_trace(events: list[dict], raw_index: dict) -> dict | None:
    """Satu gempa nyata dari tiga lembaga, lengkap dengan payload mentah, hasil Transform, dan skor matching."""
    def felt(ev):
        for r in ev["reports"]:
            hit = raw_index.get((r["source"], r["source_id"]))
            if r["source"] == "bmkg" and hit and hit[1].get("feltOnStations"):
                return 1
        return 0

    cands = [e for e in events if e["source_count"] >= 3 and e["event_type"] == "gempa"
             and all((r["source"], r["source_id"]) in raw_index for r in e["reports"])]
    if not cands:
        return None
    ev = max(cands, key=lambda e: (felt(e), e["severity"] == "tinggi", e["magnitude"]))
    reports = []
    for r in sorted(ev["reports"], key=lambda r: ["bmkg", "usgs", "gdacs"].index(r["source"])):
        fmt, rec, clean, meta = raw_index[(r["source"], r["source_id"])]
        reports.append({
            "source": r["source"],
            "format": fmt,
            "raw_routing_key": f"raw.{r['source']}.{fmt}",
            "clean_routing_key": f"clean.{clean['event_type']}.{clean['severity']}",
            "raw": _short_raw(rec),
            "clean": clean,
        })
    pairs = []
    reps = ev["reports"]
    for i in range(len(reps)):
        for j in range(i + 1, len(reps)):
            a, b = reps[i], reps[j]
            t_a = datetime.fromisoformat(a["event_time"].replace("Z", "+00:00"))
            t_b = datetime.fromisoformat(b["event_time"].replace("Z", "+00:00"))
            dt_s = round(abs((t_a - t_b).total_seconds()), 2)
            dist_k = round(haversine_km(a["lat"], a["lon"], b["lat"], b["lon"]), 2)
            dmag = round(abs((a["magnitude"] or 0.0) - (b["magnitude"] or 0.0)), 2)
            pairs.append({"pair": f"{a['source'].upper()} + {b['source'].upper()}", "dt_sec": dt_s,
                          "dist_km": dist_k, "dmag": dmag, "score": round(match_score(dt_s, dist_k, dmag), 3)})
    return {"event_id": ev["event_id"], "reports": reports, "pairs": pairs}


def export_snapshot_from_postgres(
    out_path: Path | None = None,
    data_dir: Path | None = None,
    charts_dir: Path | None = None,
) -> Path:
    out_path = out_path or (PROJECT_ROOT / "dashboard" / "src" / "data" / "etl_snapshot.json")
    data_dir = data_dir or (PROJECT_ROOT / "data" / "raw")
    charts_dir = charts_dir or (PROJECT_ROOT / "docs" / "charts")

    # 1. Spesifikasi perangkat keras lokal nyata
    hw_file = charts_dir / "hardware_specs.json"
    hw = json.loads(hw_file.read_text(encoding="utf-8")) if hw_file.exists() else get_hardware_specs()
    environment = {
        "os": f"{hw.get('os', 'Unknown')} ({hw.get('machine', '')})".strip(),
        "cpu_count": int(hw.get("cpu_cores_logical") or os.cpu_count() or 1),
        "python": str(hw.get("python_version") or sys.version.split()[0]),
        "mode": "local_docker_postgres_real",
    }

    # 2. Statistik raw, NLP, & DLX dari data/raw
    raw_msgs = load_raw_messages(data_dir)
    raw_by_source = Counter()
    dead_by_reason = Counter()
    dead_records = []
    nlp_stats = {
        "bmkg_total": 0, "bmkg_wilayah_parsed": 0, "bmkg_dirasakan_parsed": 0,
        "usgs_total": 0, "usgs_place_parsed": 0,
        "gdacs_total": 0, "gdacs_text_parsed": 0,
    }
    nlp_examples = []
    ex_per_src = Counter()
    raw_index: dict[tuple[str, str], tuple[str, dict, dict, dict]] = {}

    for _, payload in raw_msgs:
        src = payload["source"]
        fmt = payload["format"]
        rec = payload["raw_record"]
        raw_by_source[src] += 1
        if src == "bmkg":
            nlp_stats["bmkg_total"] += 1
        elif src == "usgs":
            nlp_stats["usgs_total"] += 1
        elif src == "gdacs":
            nlp_stats["gdacs_total"] += 1

        clean, reason, meta = transform_record(payload)
        if reason is not None or clean is None:
            dead_by_reason[reason or "format_rusak"] += 1
            dead_records.append({
                "rejected_stage": "transform",
                "reason": reason or "format_rusak",
                "source": src,
                "format": fmt,
                "summary": str(rec.get("locationInIndonesian") or rec.get("Wilayah") or rec.get("place") or rec.get("title") or rec.get("name") or "")[:120],
                "lat": rec.get("latitude") or rec.get("lat"),
                "lon": rec.get("longitude") or rec.get("lon"),
                "event_type_raw": str(rec.get("type") or rec.get("eventtype") or "earthquake"),
            })
        else:
            raw_index[(src, clean["source_id"])] = (fmt, rec, clean, meta)
            if src == "bmkg":
                if meta.get("wilayah_parsed"):
                    nlp_stats["bmkg_wilayah_parsed"] += 1
                if meta.get("mmi_parsed"):
                    nlp_stats["bmkg_dirasakan_parsed"] += 1
            elif src == "usgs":
                if meta.get("wilayah_parsed"):
                    nlp_stats["usgs_place_parsed"] += 1
            elif src == "gdacs":
                if meta.get("gdacs_text_parsed"):
                    nlp_stats["gdacs_text_parsed"] += 1

            if ex_per_src[src] < 8:
                ex_per_src[src] += 1
                nlp_examples.append({
                    "source": src,
                    "source_id": clean["source_id"],
                    "raw_location": str(rec.get("locationInIndonesian") or rec.get("Wilayah") or rec.get("place") or rec.get("name") or rec.get("title") or ""),
                    "raw_felt": str(rec.get("feltOnStations") or rec.get("Dirasakan") or ""),
                    "clean_region": clean["region"],
                    "mmi_max": clean["mmi_max"],
                })

    bmkg_live_cnt = 0
    bmkg_live_file = data_dir / "bmkg_live_sample.json"
    if bmkg_live_file.exists():
        bmkg_live_cnt = len(parse_bmkg_json(bmkg_live_file.read_text(encoding="utf-8-sig")))

    gdacs_xml_cnt = 0
    gdacs_xml_file = data_dir / "gdacs_rss_sample.xml"
    if gdacs_xml_file.exists():
        gdacs_xml_cnt = len(parse_gdacs_xml(gdacs_xml_file.read_text(encoding="utf-8", errors="replace")))

    # 3. Baca data aktual dari PostgreSQL lokal
    conn = psycopg2.connect(**get_pg_config())
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM raw_archive;")
            archive_cnt = int(cur.fetchone()[0])

            cur.execute("SELECT source, COUNT(*) FROM event_reports GROUP BY source;")
            clean_by_source_db = {r[0]: int(r[1]) for r in cur.fetchall()}

            cur.execute("""
                SELECT event_id, event_time, lat, lon, depth_km, magnitude,
                       region, mmi_max, tsunami, severity, source_count
                FROM events
                ORDER BY event_time DESC;
            """)
            ev_rows = cur.fetchall()

            cur.execute("""
                SELECT event_id, source, source_id, event_time, lat, lon,
                       depth_km, magnitude, region, mmi_max
                FROM event_reports
                ORDER BY event_id, source;
            """)
            reps_by_ev: dict[int, list[dict]] = defaultdict(list)
            for r in cur.fetchall():
                reps_by_ev[int(r[0])].append({
                    "source": r[1],
                    "source_id": r[2],
                    "event_time": r[3].astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "lat": round(float(r[4]), 5),
                    "lon": round(float(r[5]), 5),
                    "depth_km": round(float(r[6]), 2) if r[6] is not None else None,
                    "magnitude": round(float(r[7]), 2) if r[7] is not None else None,
                    "region": r[8] or "",
                    "mmi_max": int(r[9]) if r[9] is not None else None,
                })

            cur.execute("""
                SELECT alert_id, source, source_id, event_time, magnitude, region, severity
                FROM alerts
                ORDER BY event_time DESC;
            """)
            alerts = [
                {
                    "alert_id": int(r[0]),
                    "source": r[1],
                    "source_id": r[2],
                    "event_time": r[3].astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "magnitude": round(float(r[4]), 2) if r[4] is not None else None,
                    "region": r[5] or "",
                    "severity": r[6],
                }
                for r in cur.fetchall()
            ]
    finally:
        conn.close()

    # 4. Susun events, map_points, monthly_summary, dan evaluasi 50 sampel
    events_by_type = Counter()
    events_by_severity = Counter()
    monthly_acc: dict[str, dict] = {}
    map_points = []
    unified_events = []
    match_pairs = []
    two_src = 0
    three_src = 0

    for row in ev_rows:
        ev_id, ev_time, lat, lon, depth_km, mag, region, mmi_max, tsunami, sev, sc = row
        ev_id = int(ev_id)
        sc = int(sc)
        reps = reps_by_ev.get(ev_id, [])
        ev_type = _infer_event_type(reps)
        sources = sorted({r["source"] for r in reps})

        events_by_type[ev_type] += 1
        events_by_severity[sev] += 1
        if sc == 2:
            two_src += 1
        elif sc >= 3:
            three_src += 1

        ym = ev_time.astimezone(timezone.utc).strftime("%Y-%m")
        m_rec = monthly_acc.setdefault(ym, {
            "month": ym, "total_events": 0, "max_magnitude": 0.0,
            "multi_source_confirmed": 0, "tinggi": 0, "sedang": 0, "rendah": 0,
        })
        m_rec["total_events"] += 1
        m_rec["max_magnitude"] = max(m_rec["max_magnitude"], round(float(mag), 2))
        if sc > 1:
            m_rec["multi_source_confirmed"] += 1
        if sev in ("tinggi", "sedang", "rendah"):
            m_rec[sev] += 1

        map_points.append([
            round(float(lat), 4),
            round(float(lon), 4),
            round(float(mag), 2),
            SEV_CODE.get(sev, 0),
            sc,
            ev_type,
            ev_id,
            ev_time.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M"),
            (region or "")[:70],
        ])

        ev_obj = {
            "event_id": ev_id,
            "event_time": ev_time.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "event_type": ev_type,
            "lat": round(float(lat), 5),
            "lon": round(float(lon), 5),
            "depth_km": round(float(depth_km), 2) if depth_km is not None else 0.0,
            "magnitude": round(float(mag), 2),
            "region": region or "",
            "mmi_max": int(mmi_max) if mmi_max is not None else None,
            "tsunami": bool(tsunami),
            "severity": sev,
            "source_count": sc,
            "sources": sources,
            "reports": reps,
        }
        if sc > 1 or sev == "tinggi" or len(unified_events) < 2500:
            unified_events.append(ev_obj)

        if len(reps) >= 2:
            for i in range(len(reps)):
                for j in range(i + 1, len(reps)):
                    a, b = reps[i], reps[j]
                    if a["source"] == b["source"]:
                        continue
                    t_a = datetime.fromisoformat(a["event_time"].replace("Z", "+00:00"))
                    t_b = datetime.fromisoformat(b["event_time"].replace("Z", "+00:00"))
                    dt_s = round(abs((t_a - t_b).total_seconds()), 2)
                    dist_k = round(haversine_km(a["lat"], a["lon"], b["lat"], b["lon"]), 2)
                    dmag = round(abs((a["magnitude"] or 0.0) - (b["magnitude"] or 0.0)), 2)
                    sc_val = round(match_score(dt_s, dist_k, dmag), 3)
                    ok = (dt_s <= 120.0) and (dist_k <= 150.0) and (dmag <= 0.8)
                    match_pairs.append({
                        "event_id": ev_id,
                        "pair": f"{a['source'].upper()}+{b['source'].upper()}",
                        "dt_sec": dt_s,
                        "dist_km": dist_k,
                        "dmag": dmag,
                        "score": sc_val,
                        "region": region or "",
                        "verified": ok,
                    })

    trace = _build_trace(unified_events, raw_index)

    # Ambil hingga 50 sampel deterministik untuk evaluasi presisi
    step = max(1, len(match_pairs) // 50) if match_pairs else 1
    samples_50 = match_pairs[::step][:50]
    precision_pct = round(100.0 * sum(1 for s in samples_50 if s["verified"]) / len(samples_50), 2) if samples_50 else 0.0
    matching_eval_50 = {
        "sample_size": len(samples_50),
        "precision_pct": precision_pct,
        "avg_dt_sec": round(sum(s["dt_sec"] for s in samples_50) / len(samples_50), 2) if samples_50 else 0.0,
        "avg_dist_km": round(sum(s["dist_km"] for s in samples_50) / len(samples_50), 2) if samples_50 else 0.0,
        "avg_dmag": round(sum(s["dmag"] for s in samples_50) / len(samples_50), 2) if samples_50 else 0.0,
        "samples": samples_50,
    }

    # 5. Baca benchmark nyata dari docs/charts/benchmark.csv
    bench_csv = charts_dir / "benchmark.csv"
    benchmarks = []
    if bench_csv.exists():
        df_b = pd.read_csv(bench_csv)
        if "scenario" in df_b.columns:
            benchmarks = build_dashboard_benchmark_rows(df_b)
        elif "scenario_id" in df_b.columns:
            benchmarks = df_b.to_dict(orient="records")

    snapshot = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "period": "2024-12-01 s.d. 2026-11-30",
        "bbox": {"min_lat": -11.5, "max_lat": 6.5, "min_lon": 94.5, "max_lon": 141.5},
        "environment": environment,
        "summary": {
            "raw_total": sum(raw_by_source.values()),
            "raw_by_source": {
                "bmkg": int(raw_by_source.get("bmkg", 0)),
                "usgs": int(raw_by_source.get("usgs", 0)),
                "gdacs": int(raw_by_source.get("gdacs", 0)),
            },
            "bmkg_live_sample_count": bmkg_live_cnt,
            "gdacs_xml_sample_count": gdacs_xml_cnt,
            "archive_count": archive_cnt,
            "dead_count": sum(dead_by_reason.values()),
            "dead_by_reason": dict(dead_by_reason),
            "clean_reports_count": sum(clean_by_source_db.values()),
            "clean_by_source": {
                "bmkg": int(clean_by_source_db.get("bmkg", 0)),
                "usgs": int(clean_by_source_db.get("usgs", 0)),
                "gdacs": int(clean_by_source_db.get("gdacs", 0)),
            },
            "events_count": len(ev_rows),
            "events_by_type": dict(events_by_type),
            "events_by_severity": dict(events_by_severity),
            "multi_source_confirmed_count": two_src + three_src,
            "two_source_count": two_src,
            "three_source_count": three_src,
            "alerts_count": len(alerts),
        },
        "nlp": {"stats": nlp_stats, "examples": nlp_examples},
        "dead_letter_records": dead_records,
        "monthly_summary": [monthly_acc[k] for k in sorted(monthly_acc.keys())],
        "events": unified_events,
        "map_points": map_points,
        "alerts": alerts,
        "matching_eval_50": matching_eval_50,
        "benchmarks": benchmarks,
        "trace": trace,
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(snapshot, ensure_ascii=False), encoding="utf-8")
    print(
        f"[Export Snapshot] Sukses menulis {out_path} "
        f"(env={environment['os']}, events={len(ev_rows)}, reports={sum(clean_by_source_db.values())}, "
        f"alerts={len(alerts)}, benchmarks={len(benchmarks)} baris)"
    )
    return out_path


if __name__ == "__main__":
    export_snapshot_from_postgres()
