import argparse
import csv
import io
import json
import time
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import requests

from src.common.rabbitmq import (
    EXCHANGE_RAW,
    publish_message,
    send_to_dlx,
    start_consumer,
)

HTTP_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; AggregatorGempaETL-UNESA/3.1; +https://github.com/D3FAULT-web/aggregator-gempa-etl)",
    "Accept": "application/json, application/xml, text/csv, */*",
}

BMKG_LIVE_URL = "https://data.bmkg.go.id/DataMKG/TEWS/gempadirasakan.json"
BMKG_ARCHIVE_CANDIDATE_URLS = [
    "https://raw.githubusercontent.com/darcien/gempa_bumi/main/gempadirasakan.json",
    "https://raw.githubusercontent.com/darcien/gempa_bumi/master/gempadirasakan.json",
    "https://raw.githubusercontent.com/darcien/gempa_bumi/main/data/gempadirasakan.json",
    "https://raw.githubusercontent.com/darcien/gempa_bumi/main/gempa_dirasakan.json",
]
BMKG_GITHUB_TREE_API = "https://api.github.com/repos/darcien/gempa_bumi/git/trees/HEAD?recursive=1"
USGS_FDSN_URL = "https://earthquake.usgs.gov/fdsnws/event/1/query"
GDACS_RSS_URL = "https://www.gdacs.org/xml/rss_7d.xml"
GDACS_API_URL = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH"

ID_MIN_LAT, ID_MAX_LAT = -11.5, 6.5
ID_MIN_LON, ID_MAX_LON = 94.5, 141.5


def parse_bmkg_json(raw_data: str | bytes | dict | list) -> list[dict]:
    """Mengurai feed langsung BMKG (JSON bersarang Infogempa.gempa) atau list JSON."""
    if isinstance(raw_data, bytes):
        raw_data = raw_data.decode("utf-8-sig")
    obj = json.loads(raw_data) if isinstance(raw_data, str) else raw_data

    if isinstance(obj, list):
        return [dict(item) for item in obj if isinstance(item, dict)]

    if isinstance(obj, dict):
        if "Infogempa" in obj and isinstance(obj["Infogempa"], dict):
            gempa = obj["Infogempa"].get("gempa", [])
            if isinstance(gempa, dict):
                return [dict(gempa)]
            if isinstance(gempa, list):
                return [dict(item) for item in gempa if isinstance(item, dict)]
        if "gempa" in obj:
            gempa = obj["gempa"]
            return [dict(gempa)] if isinstance(gempa, dict) else [dict(x) for x in gempa if isinstance(x, dict)]
        if "data" in obj and isinstance(obj["data"], list):
            return [dict(item) for item in obj["data"] if isinstance(item, dict)]
    return []


def parse_bmkg_arsip_json(raw_data: str | bytes | dict | list) -> list[dict]:
    """Mengurai arsip historis BMKG 2 tahun (skema darcien/gempa_bumi, JSON array, atau NDJSON)."""
    if isinstance(raw_data, bytes):
        raw_data = raw_data.decode("utf-8-sig")

    if isinstance(raw_data, str):
        stripped = raw_data.strip()
        if not stripped:
            return []
        try:
            obj = json.loads(stripped)
        except json.JSONDecodeError:
            records = []
            for line in stripped.splitlines():
                line = line.strip()
                if line:
                    item = json.loads(line)
                    if isinstance(item, dict):
                        records.append(item)
            return records
    else:
        obj = raw_data

    return parse_bmkg_json(obj)


def parse_usgs_csv(csv_text: str | bytes) -> list[dict]:
    """Mengurai tabel CSV datar dari USGS FDSN Event Web Service."""
    if isinstance(csv_text, bytes):
        csv_text = csv_text.decode("utf-8-sig")
    stripped = csv_text.strip()
    if not stripped:
        return []
    reader = csv.DictReader(io.StringIO(stripped))
    return [dict(row) for row in reader if row]


def parse_gdacs_xml(xml_text: str | bytes) -> list[dict]:
    """Mengurai feed RSS XML ber-namespace GDACS (georss, gdacs, geo, dc)."""
    if isinstance(xml_text, bytes):
        xml_text = xml_text.decode("utf-8", errors="replace")

    root = ET.fromstring(xml_text.strip())
    ns = {
        "georss": "http://www.georss.org/georss",
        "gdacs": "http://www.gdacs.org",
        "geo": "http://www.w3.org/2003/01/geo/wgs84_pos#",
        "dc": "http://purl.org/dc/elements/1.1/",
    }

    def _txt(el, path):
        found = el.find(path, ns)
        return found.text.strip() if (found is not None and found.text) else None

    records = []
    for item in root.findall(".//item"):
        sev_el = item.find("gdacs:severity", ns)
        pop_el = item.find("gdacs:population", ns)
        rec = {
            "eventid": _txt(item, "gdacs:eventid") or _txt(item, "guid"),
            "episodeid": _txt(item, "gdacs:episodeid"),
            "eventtype": _txt(item, "gdacs:eventtype") or "EQ",
            "alertlevel": _txt(item, "gdacs:alertlevel"),
            "alertscore": _txt(item, "gdacs:alertscore"),
            "title": _txt(item, "title"),
            "description": _txt(item, "description"),
            "fromdate": _txt(item, "gdacs:fromdate") or _txt(item, "pubDate"),
            "todate": _txt(item, "gdacs:todate"),
            "pubDate": _txt(item, "pubDate"),
            "country": _txt(item, "gdacs:country"),
            "georss:point": _txt(item, "georss:point"),
            "geo:lat": _txt(item, "geo:lat"),
            "geo:long": _txt(item, "geo:long"),
            "severity_text": sev_el.text.strip() if (sev_el is not None and sev_el.text) else None,
            "severity_value": sev_el.attrib.get("value") if sev_el is not None else None,
            "severity_unit": sev_el.attrib.get("unit") if sev_el is not None else None,
            "population_text": pop_el.text.strip() if (pop_el is not None and pop_el.text) else None,
            "population_value": pop_el.attrib.get("value") if pop_el is not None else None,
            "link": _txt(item, "link"),
        }
        records.append(rec)
    return records


def parse_gdacs_geojson(raw_data: str | bytes | dict) -> list[dict]:
    """Mengurai koleksi GeoJSON GDACS secara defensif menjadi daftar rekaman datar."""
    if isinstance(raw_data, bytes):
        raw_data = raw_data.decode("utf-8-sig")
    obj = json.loads(raw_data) if isinstance(raw_data, str) else raw_data

    features = obj.get("features", []) if isinstance(obj, dict) else []
    records = []
    for feat in features:
        if not isinstance(feat, dict):
            continue
        props = dict(feat.get("properties") or {})
        geom = feat.get("geometry") or {}
        coords = geom.get("coordinates") or []
        if isinstance(coords, list) and len(coords) >= 2:
            props.setdefault("lon", coords[0])
            props.setdefault("lat", coords[1])
        if feat.get("id") is not None:
            props.setdefault("feature_id", feat["id"])
        records.append(props)
    return records


def fetch_bmkg_live(timeout: int = 30) -> tuple[str, list[dict]]:
    resp = requests.get(BMKG_LIVE_URL, headers=HTTP_HEADERS, timeout=timeout)
    resp.raise_for_status()
    return "json", parse_bmkg_json(resp.text)


def fetch_usgs_live(hours: int = 24, timeout: int = 30) -> tuple[str, list[dict]]:
    end_dt = datetime.now(timezone.utc)
    start_dt = end_dt - timedelta(hours=hours)
    params = {
        "format": "csv",
        "starttime": start_dt.strftime("%Y-%m-%dT%H:%M:%S"),
        "endtime": end_dt.strftime("%Y-%m-%dT%H:%M:%S"),
        "minlatitude": ID_MIN_LAT,
        "maxlatitude": ID_MAX_LAT,
        "minlongitude": ID_MIN_LON,
        "maxlongitude": ID_MAX_LON,
        "minmagnitude": 2.5,
    }
    resp = requests.get(USGS_FDSN_URL, params=params, headers=HTTP_HEADERS, timeout=timeout)
    resp.raise_for_status()
    return "csv", parse_usgs_csv(resp.text)


def _gdacs_in_bbox(rec: dict) -> bool:
    """Feed GDACS bersifat global; saring ke kotak Indonesia seperti query USGS agar q.dead hanya berisi data bermasalah."""
    lat, lon = rec.get("lat"), rec.get("lon")
    if (lat is None or lon is None) and rec.get("georss:point"):
        parts = str(rec["georss:point"]).split()
        lat, lon = (parts + [None, None])[:2]
    try:
        return ID_MIN_LAT <= float(lat) <= ID_MAX_LAT and ID_MIN_LON <= float(lon) <= ID_MAX_LON
    except (TypeError, ValueError):
        return True  # koordinat rusak tetap diteruskan agar Transform menolaknya dengan alasan format_rusak


def fetch_gdacs_live(timeout: int = 30) -> tuple[str, list[dict]]:
    try:
        resp = requests.get(GDACS_RSS_URL, headers={"User-Agent": "curl/8.0.1"}, timeout=timeout)
        resp.raise_for_status()
        records = parse_gdacs_xml(resp.content)
        if records:
            return "xml", [r for r in records if _gdacs_in_bbox(r)]
    except Exception:
        pass

    end_dt = datetime.now(timezone.utc).date()
    start_dt = end_dt - timedelta(days=30)
    params = {
        "eventlist": "EQ;FL;TC;VO",
        "fromdate": start_dt.isoformat(),
        "todate": end_dt.isoformat(),
        "alertlevel": "Green;Orange;Red",
    }
    headers = dict(HTTP_HEADERS, Accept="application/json")
    resp = requests.get(GDACS_API_URL, params=params, headers=headers, timeout=timeout)
    resp.raise_for_status()
    return "geojson", [r for r in parse_gdacs_geojson(resp.json()) if _gdacs_in_bbox(r)]


def _month_ranges(start_str: str, end_str: str) -> list[tuple[str, str]]:
    start = date.fromisoformat(start_str)
    end = date.fromisoformat(end_str)
    ranges = []
    cur = start
    while cur <= end:
        if cur.month == 12:
            nxt_month = date(cur.year + 1, 1, 1)
        else:
            nxt_month = date(cur.year, cur.month + 1, 1)
        chunk_end = min(nxt_month - timedelta(days=1), end)
        ranges.append((cur.isoformat(), chunk_end.isoformat()))
        cur = nxt_month
    return ranges


def _discover_darcien_urls(timeout: int = 30) -> list[str]:
    discovered = []
    try:
        resp = requests.get(BMKG_GITHUB_TREE_API, headers=HTTP_HEADERS, timeout=timeout)
        if resp.status_code == 200:
            tree = resp.json().get("tree", [])
            for item in tree:
                p = str(item.get("path", ""))
                if p.lower().endswith(".json") and ("dirasakan" in p.lower() or "gempa" in p.lower()):
                    discovered.append(f"https://raw.githubusercontent.com/darcien/gempa_bumi/HEAD/{p}")
    except Exception:
        pass
    return discovered


def _filter_bmkg_date_range(records: list[dict], start_date: str, end_date: str) -> list[dict]:
    s_dt = date.fromisoformat(start_date)
    e_dt = date.fromisoformat(end_date)
    filtered = []
    for rec in records:
        raw_ts = rec.get("earthquakeAt") or rec.get("DateTime") or rec.get("datetime") or rec.get("waktu")
        if raw_ts:
            try:
                dt = datetime.fromisoformat(str(raw_ts).replace("Z", "+00:00"))
                if s_dt <= dt.date() <= e_dt:
                    filtered.append(rec)
                continue
            except Exception:
                pass
        filtered.append(rec)
    return filtered


def download_bmkg_archive(
    out_path: str | Path,
    start_date: str = "2024-12-01",
    end_date: str = "2026-11-30",
    filter_range: bool = True,
    timeout: int = 60,
    force: bool = False,
) -> list[dict]:
    """Mengunduh arsip historis asli BMKG (atau memakai berkas lokal yang sudah tersedia)."""
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if not force and out_path.exists() and out_path.stat().st_size > 100:
        existing = parse_bmkg_arsip_json(out_path.read_text(encoding="utf-8-sig"))
        if existing:
            print(f"[BMKG] Memakai arsip lokal yang sudah tersedia: {out_path} ({len(existing)} rekaman)")
            return existing

    urls = list(BMKG_ARCHIVE_CANDIDATE_URLS) + _discover_darcien_urls(timeout=timeout)
    last_err = None
    for url in dict.fromkeys(urls):
        try:
            resp = requests.get(url, headers=HTTP_HEADERS, timeout=timeout)
            if resp.status_code == 200 and resp.text.strip():
                records = parse_bmkg_arsip_json(resp.text)
                if records:
                    if filter_range:
                        records = _filter_bmkg_date_range(records, start_date, end_date)
                    out_path.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")
                    print(f"[BMKG] Berhasil mengunduh {len(records)} rekaman dari {url}")
                    return records
        except Exception as exc:
            last_err = exc

    raise RuntimeError(
        f"Gagal mengunduh arsip BMKG otomatis ({last_err}). "
        f"Silakan unduh manual dari https://github.com/darcien/gempa_bumi dan simpan ke {out_path}."
    )


def download_usgs_history(
    out_path: str | Path,
    start_date: str = "2024-12-01",
    end_date: str = "2026-11-30",
    min_mag: float = 2.5,
    timeout: int = 60,
    force: bool = False,
) -> list[dict]:
    """Mengunduh data historis asli USGS 2 tahun per bulan (<20.000 event/query)."""
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if not force and out_path.exists() and out_path.stat().st_size > 100:
        existing = parse_usgs_csv(out_path.read_text(encoding="utf-8-sig"))
        if existing:
            print(f"[USGS] Memakai berkas lokal yang sudah tersedia: {out_path} ({len(existing)} baris)")
            return existing

    today_iso = datetime.now(timezone.utc).date().isoformat()
    effective_end = min(end_date, today_iso)
    all_rows: list[dict] = []
    seen_ids: set[str] = set()
    fieldnames: list[str] | None = None

    for s_dt, e_dt in _month_ranges(start_date, effective_end):
        params = {
            "format": "csv",
            "starttime": f"{s_dt}T00:00:00",
            "endtime": f"{e_dt}T23:59:59",
            "minlatitude": ID_MIN_LAT,
            "maxlatitude": ID_MAX_LAT,
            "minlongitude": ID_MIN_LON,
            "maxlongitude": ID_MAX_LON,
            "minmagnitude": min_mag,
        }
        resp = requests.get(USGS_FDSN_URL, params=params, headers=HTTP_HEADERS, timeout=timeout)
        if resp.status_code == 204 or not resp.text.strip():
            continue
        resp.raise_for_status()
        rows = parse_usgs_csv(resp.text)
        if rows and fieldnames is None:
            fieldnames = list(rows[0].keys())
        for r in rows:
            rid = r.get("id")
            if rid and rid not in seen_ids:
                seen_ids.add(rid)
                all_rows.append(r)
        print(f"[USGS] {s_dt} s.d. {e_dt}: +{len(rows)} baris (total unik: {len(all_rows)})")
        time.sleep(0.2)

    if fieldnames:
        with out_path.open("w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(all_rows)
    return all_rows


def download_gdacs_history(
    out_path: str | Path,
    start_date: str = "2024-12-01",
    end_date: str = "2026-11-30",
    timeout: int = 60,
    force: bool = False,
) -> dict:
    """Mengunduh data historis asli GDACS GeoJSON wilayah Indonesia per bulan."""
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if not force and out_path.exists() and out_path.stat().st_size > 100:
        existing = json.loads(out_path.read_text(encoding="utf-8-sig"))
        if existing.get("features"):
            print(f"[GDACS GeoJSON] Memakai berkas lokal yang sudah tersedia: {out_path} ({len(existing['features'])} fitur)")
            return existing

    today_iso = datetime.now(timezone.utc).date().isoformat()
    effective_end = min(end_date, today_iso)
    headers = dict(HTTP_HEADERS, Accept="application/json")
    seen: dict[tuple, dict] = {}

    for s_dt, e_dt in _month_ranges(start_date, effective_end):
        for evtype in ("EQ", "FL", "TC", "VO"):
            params = {
                "eventlist": evtype,
                "fromdate": s_dt,
                "todate": e_dt,
                "alertlevel": "Green;Orange;Red",
            }
            try:
                resp = requests.get(GDACS_API_URL, params=params, headers=headers, timeout=timeout)
                if resp.status_code != 200 or not resp.text.strip():
                    continue
                for feat in resp.json().get("features", []):
                    coords = (feat.get("geometry") or {}).get("coordinates") or []
                    props = feat.get("properties") or {}
                    if len(coords) >= 2:
                        lon, lat = float(coords[0]), float(coords[1])
                        in_box = (ID_MIN_LAT <= lat <= ID_MAX_LAT and ID_MIN_LON <= lon <= ID_MAX_LON)
                        if in_box or "Indonesia" in str(props.get("country", "")):
                            key = (props.get("eventtype"), props.get("eventid"))
                            seen[key] = feat
            except Exception as exc:
                print(f"[GDACS] Peringatan {evtype} {s_dt}..{e_dt}: {exc}")
            time.sleep(0.1)

    fc = {"type": "FeatureCollection", "features": list(seen.values())}
    out_path.write_text(json.dumps(fc, ensure_ascii=False, indent=2), encoding="utf-8")
    return fc


def download_gdacs_rss_snapshot(out_path: str | Path, timeout: int = 30, force: bool = False) -> list[dict]:
    """Menyimpan snapshot asli GDACS RSS XML ke data/raw/ untuk demonstrasi parser XML."""
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if not force and out_path.exists() and out_path.stat().st_size > 100:
        recs = parse_gdacs_xml(out_path.read_text(encoding="utf-8", errors="replace"))
        if recs:
            print(f"[GDACS XML] Memakai sampel lokal yang sudah tersedia: {out_path} ({len(recs)} item)")
            return recs

    resp = requests.get(GDACS_RSS_URL, headers={"User-Agent": "curl/8.0.1"}, timeout=timeout)
    resp.raise_for_status()
    out_path.write_text(resp.text, encoding="utf-8")
    records = parse_gdacs_xml(resp.text)
    print(f"[GDACS RSS] Tersimpan snapshot XML ({len(records)} item) ke {out_path}")
    return records


def make_extract_handler(expected_source: str):
    def handle_job(ch, method, properties, body):
        job = {}
        try:
            job = json.loads(body.decode("utf-8"))
            src = job.get("source", expected_source).lower()
            delay_s = float(job.get("delay_s", 0.0) or 0.0)
            if delay_s > 0:
                print(f"[Extract:{src}] Simulasi sumber lambat: jeda {delay_s} detik...")
                time.sleep(delay_s)

            if src == "bmkg":
                fmt, records = fetch_bmkg_live()
            elif src == "usgs":
                fmt, records = fetch_usgs_live()
            elif src == "gdacs":
                fmt, records = fetch_gdacs_live()
            else:
                raise ValueError(f"Sumber tidak dikenal: {src}")

            routing_key = f"raw.{src}.{fmt}"
            for rec in records:
                payload = {"source": src, "format": fmt, "raw_record": rec}
                publish_message(
                    ch,
                    EXCHANGE_RAW,
                    routing_key=routing_key,
                    payload=payload,
                    headers={"extracted_at_ms": int(time.time() * 1000)},
                )

            ch.basic_ack(delivery_tag=method.delivery_tag)
            print(f"[Extract:{src}] Menerbitkan {len(records)} rekaman ke '{routing_key}'")
        except Exception as exc:
            send_to_dlx(
                ch,
                job if job else {"raw_body": body.decode("utf-8", errors="replace")},
                reason=str(exc),
                stage=f"extract:{expected_source}",
            )
            ch.basic_ack(delivery_tag=method.delivery_tag)

    return handle_job


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Extract Worker multiformat (BMKG/USGS/GDACS)")
    parser.add_argument("--source", required=True, choices=["bmkg", "usgs", "gdacs"])
    args = parser.parse_args()
    start_consumer(f"q.extract.{args.source}", make_extract_handler(args.source), prefetch_count=5)
