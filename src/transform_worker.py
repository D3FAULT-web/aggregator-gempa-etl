import json
import math
import re
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import Any

from src.common.rabbitmq import (
    EXCHANGE_CLEAN,
    publish_message,
    send_to_dlx,
    start_consumer,
)

ID_MIN_LAT, ID_MAX_LAT = -11.5, 6.5
ID_MIN_LON, ID_MAX_LON = 94.5, 141.5

ARAH_ID_MAP = {
    "utara": "Utara",
    "timurlaut": "Timur Laut",
    "timur laut": "Timur Laut",
    "timur": "Timur",
    "tenggara": "Tenggara",
    "selatan": "Selatan",
    "baratdaya": "Barat Daya",
    "barat daya": "Barat Daya",
    "barat": "Barat",
    "baratlaut": "Barat Laut",
    "barat laut": "Barat Laut",
}

ARAH_EN_MAP = {
    "N": "Utara",
    "NNE": "Utara-Timur Laut",
    "NE": "Timur Laut",
    "ENE": "Timur-Timur Laut",
    "E": "Timur",
    "ESE": "Timur-Tenggara",
    "SE": "Tenggara",
    "SSE": "Selatan-Tenggara",
    "S": "Selatan",
    "SSW": "Selatan-Barat Daya",
    "SW": "Barat Daya",
    "WSW": "Barat-Barat Daya",
    "W": "Barat",
    "WNW": "Barat-Barat Laut",
    "NW": "Barat Laut",
    "NNW": "Utara-Barat Laut",
}

ROMAN_MMI = {
    "XII": 12, "XI": 11, "X": 10, "IX": 9, "VIII": 8, "VII": 7,
    "VI": 6, "V": 5, "IV": 4, "III": 3, "II": 2, "I": 1,
}

BULAN_ID = {
    "jan": 1, "januari": 1, "feb": 2, "februari": 2, "mar": 3, "maret": 3,
    "apr": 4, "april": 4, "mei": 5, "may": 5, "jun": 6, "juni": 6,
    "jul": 7, "juli": 7, "agu": 8, "agustus": 8, "aug": 8,
    "sep": 9, "september": 9, "okt": 10, "oktober": 10, "oct": 10,
    "nov": 11, "november": 11, "des": 12, "desember": 12, "dec": 12,
}

GDACS_EVENT_TYPE_MAP = {
    "EQ": "gempa",
    "FL": "banjir",
    "TC": "siklon",
    "VO": "gunung_api",
    "DR": "kekeringan",
    "WF": "kebakaran_hutan",
}

_ARAH_ID_PATTERN = "|".join(sorted(ARAH_ID_MAP.keys(), key=len, reverse=True))
# Jarak, satuan "km", dan arah dibuat opsional karena arsip BMKG memuat varian
# "63 Tenggara X", "74 Km Tenggara, X", "dilaut 125 ...", "barat daya X", "33 km X".
_WILAYAH_RE = re.compile(
    rf"^(?:pusat\s+gempa\s+berada\s+)?(?:di\s*(?=darat|laut|\d))?(?:(?P<medium>darat|laut)\b\s*,?\s*)?"
    rf"(?:(?P<dist>\d+(?:[.,]\d+)?)\s*(?:km\b)?\s*,?\s*)?(?:arah\s+)?"
    rf"(?:(?P<arah>{_ARAH_ID_PATTERN})\b\s*,?\s*)?"
    rf"(?P<lokasi>.+)$",
    re.IGNORECASE,
)
_ARAH_HYPHEN_RE = re.compile(r"\b(barat|timur)\s*-\s*(laut|daya)\b", re.IGNORECASE)

_ROMAN_TOKEN = r"(?:XII|XI|IX|X|VIII|VII|VI|IV|V|III|II|I)"
# Sebagian kecil arsip menulis skala MMI dengan angka Arab ("2 Ciwidey").
_MMI_TOKEN = rf"(?:{_ROMAN_TOKEN}|1[0-2]|[1-9])"
_MMI_PREFIX_RE = re.compile(
    rf"^(?P<r1>{_MMI_TOKEN})(?:\s*[-–]\s*(?P<r2>{_MMI_TOKEN}))?\s+(?P<loc>.+)$"
)
_MMI_SUFFIX_RE = re.compile(
    rf"^(?P<loc>.+?)\s+(?P<r1>{_ROMAN_TOKEN})(?:\s*[-–]\s*(?P<r2>{_ROMAN_TOKEN}))?$"
)
_USGS_PLACE_RE = re.compile(
    r"^(?P<dist>\d+(?:[.,]\d+)?)\s*km\s+(?P<dir>NNE|ENE|ESE|SSE|SSW|WSW|WNW|NNW|NE|SE|SW|NW|N|E|S|W)\s+of\s+(?P<loc>.+)$",
    re.IGNORECASE,
)


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Menghitung jarak permukaan bumi (km) antara dua titik koordinat."""
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(math.sqrt(min(1.0, max(0.0, a))))


def match_score(dt_sec: float, dist_km: float, dmag: float = 0.0) -> float:
    """Skor selisih ternormalisasi untuk memilih kandidat pencocokan terbaik."""
    return (abs(dt_sec) / 120.0) + (abs(dist_km) / 150.0) + (abs(dmag) / 0.8)


def _normalize_region_abbrev(text: str) -> str:
    text = re.sub(r"\bKab\.\s*", "Kabupaten ", text, flags=re.IGNORECASE)
    text = re.sub(r"\bProv\.\s*", "Provinsi ", text, flags=re.IGNORECASE)
    text = re.sub(r"\bKep\.\s*", "Kepulauan ", text, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", text).strip(" ,.-")


def parse_wilayah(text: str | None) -> dict[str, Any]:
    """NLP 1: Mengurai teks Wilayah BMKG menjadi medium, jarak, arah, dan nama wilayah."""
    if not text or not str(text).strip():
        return {"parsed": False, "medium": None, "distance_km": None, "direction": None, "location": None, "formatted": ""}
    raw = _ARAH_HYPHEN_RE.sub(r"\1 \2", str(text).strip())
    m = _WILAYAH_RE.match(raw)
    if not m or not (m.group("medium") or m.group("dist") or m.group("arah")):
        cleaned = _normalize_region_abbrev(raw)
        return {"parsed": False, "medium": None, "distance_km": None, "direction": None, "location": cleaned, "formatted": cleaned}

    medium = m.group("medium").capitalize() if m.group("medium") else None
    dist = float(m.group("dist").replace(",", ".")) if m.group("dist") else None
    arah = None
    if m.group("arah"):
        arah_key = re.sub(r"[\s-]+", " ", m.group("arah").strip().lower())
        arah = ARAH_ID_MAP.get(arah_key, ARAH_ID_MAP.get(arah_key.replace(" ", ""), m.group("arah").strip().title()))
    lokasi = _normalize_region_abbrev(m.group("lokasi"))

    parts = []
    if dist is not None:
        parts.append(f"{int(dist) if dist.is_integer() else f'{dist:.1f}'} km")
    if arah:
        parts.append(arah)
    parts.append(lokasi)
    formatted = " ".join(parts)
    if medium:
        formatted = f"{formatted} ({medium})"

    return {
        "parsed": True,
        "medium": medium,
        "distance_km": dist,
        "direction": arah,
        "location": lokasi,
        "formatted": formatted,
    }


def _mmi_value(token: str) -> int | None:
    return int(token) if token.isdigit() else ROMAN_MMI.get(token.upper())


def parse_dirasakan(text: str | None) -> dict[str, Any]:
    """NLP 2: Mengurai kolom Dirasakan BMKG menjadi daftar (wilayah, mmi_min, mmi_max) dan mmi_max."""
    if not text or str(text).strip() in ("", "-", "Tidak dirasakan"):
        return {"parsed": False, "entries": [], "mmi_max": None}

    entries = []
    max_val = None
    parts = [p.strip() for p in re.split(r"[,;]+", str(text)) if p.strip()]
    for part in parts:
        norm = re.sub(r"\s+", " ", part).strip()
        m = _MMI_PREFIX_RE.match(norm) or _MMI_SUFFIX_RE.match(norm)
        if m:
            r1 = _mmi_value(m.group("r1"))
            r2 = _mmi_value(m.group("r2")) if m.group("r2") else r1
            loc = _normalize_region_abbrev(m.group("loc"))
            if r1 is not None:
                hi = max(r1, r2 or r1)
                lo = min(r1, r2 or r1)
                entries.append({"region": loc, "mmi_min": lo, "mmi_max": hi})
                max_val = hi if (max_val is None or hi > max_val) else max_val
        else:
            found = re.findall(rf"\b({_ROMAN_TOKEN})\b", norm.upper())
            if found:
                vals = [ROMAN_MMI[tok] for tok in found if tok in ROMAN_MMI]
                if vals:
                    hi, lo = max(vals), min(vals)
                    loc = re.sub(rf"\b{_ROMAN_TOKEN}\b", "", norm, flags=re.IGNORECASE)
                    loc = _normalize_region_abbrev(loc.replace("-", " "))
                    entries.append({"region": loc or norm, "mmi_min": lo, "mmi_max": hi})
                    max_val = hi if (max_val is None or hi > max_val) else max_val

    return {"parsed": len(entries) > 0, "entries": entries, "mmi_max": max_val}


def parse_usgs_place(place: str | None) -> dict[str, Any]:
    """NLP 3: Menerjemahkan 16 arah mata angin USGS berbahasa Inggris ke bahasa Indonesia."""
    if not place or not str(place).strip():
        return {"parsed": False, "distance_km": None, "direction": None, "location": "", "formatted": ""}
    raw = str(place).strip()
    m = _USGS_PLACE_RE.match(raw)
    if not m:
        return {"parsed": False, "distance_km": None, "direction": None, "location": raw, "formatted": raw}

    dist = float(m.group("dist").replace(",", "."))
    dir_en = m.group("dir").upper()
    dir_id = ARAH_EN_MAP.get(dir_en, dir_en)
    loc = m.group("loc").strip()
    dist_str = str(int(dist)) if dist.is_integer() else f"{dist:.1f}"
    return {
        "parsed": True,
        "distance_km": dist,
        "direction": dir_id,
        "location": loc,
        "formatted": f"{dist_str} km {dir_id} {loc}",
    }


def parse_gdacs_text(title: str | None, description: str | None = None, extra: str | None = None) -> dict[str, Any]:
    """NLP 4: Mengekstrak magnitudo, kedalaman (km), dan estimasi populasi terdampak dari teks GDACS."""
    combined = " ".join(x for x in (title, description, extra) if x).strip()
    mag = None
    depth = None
    pop = None

    # \b mencegah "from: 18" pada teks siklon terbaca sebagai magnitudo 18.
    m_mag = re.search(r"\b(?:Magnitude|M)\s*[:=]?\s*(\d+(?:[.,]\d+)?)", combined, re.IGNORECASE)
    if m_mag:
        mag = float(m_mag.group(1).replace(",", "."))

    m_depth = re.search(r"Depth\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*km", combined, re.IGNORECASE)
    if m_depth:
        depth = float(m_depth.group(1).replace(",", "."))

    # GDACS menulis "10 thousand in 100km" / "20 thousand in MMI I", bukan selalu "people".
    m_pop = re.search(
        r"(\d[\d,\.]*)\s*(million|thousand)?\s*(?:people|inhabitants|population|in\s+(?:\d+\s*km|MMI))",
        combined,
        re.IGNORECASE,
    )
    if m_pop:
        num = float(m_pop.group(1).replace(",", ""))
        unit = (m_pop.group(2) or "").lower()
        if unit == "million":
            num *= 1_000_000
        elif unit == "thousand":
            num *= 1_000
        pop = int(num)

    return {"magnitude": mag, "depth_km": depth, "population": pop, "parsed": any(v is not None for v in (mag, depth, pop))}


def _parse_datetime_utc(val: Any) -> datetime | None:
    if not val:
        return None
    s = str(val).strip()
    if not s:
        return None
    try:
        iso = s.replace("Z", "+00:00")
        dt = datetime.fromisoformat(iso)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        pass
    try:
        dt = parsedate_to_datetime(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        pass
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y/%m/%d %H:%M:%S", "%d/%m/%Y %H:%M:%S"):
        try:
            return datetime.strptime(s, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def _parse_bmkg_tanggal_jam(tanggal: str | None, jam: str | None) -> datetime | None:
    if not tanggal or not jam:
        return None
    m_tgl = re.match(r"(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})", str(tanggal).strip())
    m_jam = re.search(r"(\d{1,2}):(\d{2}):(\d{2})", str(jam).strip())
    if not (m_tgl and m_jam):
        return None
    mon = BULAN_ID.get(m_tgl.group(2).lower())
    if not mon:
        return None
    offset_hours = 7
    jam_up = str(jam).upper()
    if "WITA" in jam_up:
        offset_hours = 8
    elif "WIT" in jam_up and "WITA" not in jam_up:
        offset_hours = 9
    elif "UTC" in jam_up or "GMT" in jam_up:
        offset_hours = 0
    tz = timezone(timedelta(hours=offset_hours))
    dt = datetime(
        int(m_tgl.group(3)), mon, int(m_tgl.group(1)),
        int(m_jam.group(1)), int(m_jam.group(2)), int(m_jam.group(3)),
        tzinfo=tz,
    )
    return dt.astimezone(timezone.utc)


def _parse_float(val: Any) -> float | None:
    if val is None or val == "":
        return None
    if isinstance(val, (int, float)):
        return float(val)
    m = re.search(r"-?\d+(?:[.,]\d+)?", str(val))
    if not m:
        return None
    return float(m.group(0).replace(",", "."))


def _parse_bmkg_coords(rec: dict) -> tuple[float | None, float | None]:
    if rec.get("latitude") is not None and rec.get("longitude") is not None:
        return _parse_float(rec.get("latitude")), _parse_float(rec.get("longitude"))

    coord = rec.get("Coordinates") or rec.get("coordinates")
    if coord and "," in str(coord):
        parts = str(coord).split(",")
        if len(parts) >= 2:
            return _parse_float(parts[0]), _parse_float(parts[1])

    lat_s = rec.get("Lintang") or rec.get("lintang")
    lon_s = rec.get("Bujur") or rec.get("bujur")
    lat = _parse_float(lat_s)
    lon = _parse_float(lon_s)
    if lat is not None and lat_s and "LS" in str(lat_s).upper():
        lat = -abs(lat)
    if lon is not None and lon_s and "BB" in str(lon_s).upper():
        lon = -abs(lon)
    return lat, lon


def _normalize_bmkg_id(dt_utc: datetime, raw_id: Any = None) -> str:
    if raw_id and re.fullmatch(r"\d{14}", str(raw_id).strip()):
        return str(raw_id).strip()
    wib_dt = dt_utc.astimezone(timezone(timedelta(hours=7)))
    return wib_dt.strftime("%Y%m%d%H%M%S")


def compute_severity(
    magnitude: float | None,
    mmi_max: int | None,
    tsunami: bool,
    gdacs_alert: str | None = None,
) -> str:
    """Klasifikasi heuristik tingkat kepentingan (rendah / sedang / tinggi) untuk topic routing."""
    alert_low = (gdacs_alert or "").strip().lower()
    if (
        tsunami
        or (magnitude is not None and magnitude >= 6.0)
        or (mmi_max is not None and mmi_max >= 6)
        or alert_low in ("orange", "red")
    ):
        return "tinggi"
    if (magnitude is not None and magnitude >= 5.0) or (mmi_max is not None and mmi_max >= 4):
        return "sedang"
    return "rendah"


def transform_record(
    raw_msg: dict,
    now_utc: datetime | None = None,
) -> tuple[dict | None, str | None, dict]:
    """
    Menormalisasi satu pesan kb.raw ke tepat 12 field kontrak kb.clean.
    Mendukung skema BMKG arsip (darcien/gempa_bumi), BMKG live, USGS CSV, GDACS GeoJSON & XML.
    Mengembalikan (clean_record, rejection_reason, meta_nlp).
    Kode alasan tetap: luar_wilayah, waktu_masa_depan, bukan_gempa, format_rusak.
    """
    now = now_utc or datetime.now(timezone.utc)
    if not isinstance(raw_msg, dict) or "source" not in raw_msg or "raw_record" not in raw_msg:
        return None, "format_rusak", {}

    source = str(raw_msg["source"]).strip().lower()
    rec = raw_msg["raw_record"]
    if not isinstance(rec, dict):
        return None, "format_rusak", {}

    meta: dict[str, Any] = {"wilayah_parsed": False, "mmi_parsed": False, "gdacs_text_parsed": False}

    if source == "bmkg":
        dt_utc = _parse_datetime_utc(
            rec.get("earthquakeAt") or rec.get("DateTime") or rec.get("datetime")
        )
        if dt_utc is None:
            dt_utc = _parse_bmkg_tanggal_jam(
                rec.get("Tanggal") or rec.get("tanggal"),
                rec.get("Jam") or rec.get("jam"),
            )
        lat, lon = _parse_bmkg_coords(rec)
        mag = _parse_float(rec.get("magnitude") if "magnitude" in rec else rec.get("Magnitude"))
        depth = _parse_float(
            rec.get("depthInKm") if "depthInKm" in rec else (rec.get("Kedalaman") or rec.get("kedalaman"))
        )

        if dt_utc is None or lat is None or lon is None or mag is None:
            return None, "format_rusak", meta

        source_id = _normalize_bmkg_id(dt_utc, rec.get("bmkgEarthquakeId"))

        raw_wilayah = rec.get("locationInIndonesian") or rec.get("Wilayah") or rec.get("wilayah")
        raw_dirasakan = rec.get("feltOnStations") or rec.get("Dirasakan") or rec.get("dirasakan")
        w_info = parse_wilayah(raw_wilayah)
        d_info = parse_dirasakan(raw_dirasakan)
        meta["wilayah_parsed"] = w_info["parsed"]
        meta["mmi_parsed"] = d_info["parsed"]

        potensi = str(rec.get("Potensi") or rec.get("potensi") or "").lower()
        tsunami = ("tsunami" in potensi) and ("tidak" not in potensi)

        event_type = "gempa"
        mmi_max = d_info["mmi_max"]
        region = w_info["formatted"] or str(raw_wilayah or "")
        severity = compute_severity(mag, mmi_max, tsunami)

    elif source == "usgs":
        ev_raw_type = str(rec.get("type") or "earthquake").strip().lower()
        if ev_raw_type != "earthquake":
            return None, "bukan_gempa", meta

        dt_utc = _parse_datetime_utc(rec.get("time"))
        lat = _parse_float(rec.get("latitude"))
        lon = _parse_float(rec.get("longitude"))
        mag = _parse_float(rec.get("mag"))
        depth = _parse_float(rec.get("depth"))
        source_id = str(rec.get("id") or "").strip()

        if dt_utc is None or lat is None or lon is None or mag is None or not source_id:
            return None, "format_rusak", meta

        p_info = parse_usgs_place(rec.get("place"))
        meta["wilayah_parsed"] = p_info["parsed"]

        event_type = "gempa"
        mmi_max = None
        tsunami = False
        region = p_info["formatted"] or str(rec.get("place") or "")
        severity = compute_severity(mag, mmi_max, tsunami)

    elif source == "gdacs":
        # Mendukung baik objek GeoJSON bersarang (properties+geometry) maupun rekaman datar
        if "properties" in rec and isinstance(rec["properties"], dict):
            props = dict(rec["properties"])
            coords = (rec.get("geometry") or {}).get("coordinates") or []
            if len(coords) >= 2:
                props.setdefault("lon", coords[0])
                props.setdefault("lat", coords[1])
            grec = props
        else:
            grec = rec

        raw_et = str(grec.get("eventtype") or "EQ").strip().upper()
        event_type = GDACS_EVENT_TYPE_MAP.get(raw_et, raw_et.lower())

        dt_utc = _parse_datetime_utc(grec.get("fromdate") or grec.get("pubDate") or grec.get("todate"))
        lat = _parse_float(grec.get("lat") if "lat" in grec else grec.get("geo:lat"))
        lon = _parse_float(grec.get("lon") if "lon" in grec else grec.get("geo:long"))
        if (lat is None or lon is None) and (grec.get("georss:point") or grec.get("georss_point")):
            pts = str(grec.get("georss:point") or grec.get("georss_point")).strip().split()
            if len(pts) >= 2:
                lat = _parse_float(pts[0])
                lon = _parse_float(pts[1])

        sev_data = grec.get("severitydata") if isinstance(grec.get("severitydata"), dict) else {}
        sev_text = str(sev_data.get("severitytext") or grec.get("severity_text") or "")
        title = str(grec.get("title") or grec.get("name") or grec.get("htmldescription") or "")
        desc = str(grec.get("description") or "")
        extra = f"{sev_text} {grec.get('htmldescription') or ''} {grec.get('population_text') or ''}"
        g_info = parse_gdacs_text(title, desc, extra=extra)
        meta["gdacs_text_parsed"] = g_info["parsed"]
        pop_fallback = _parse_float(grec.get("population_value"))
        meta["gdacs_population"] = g_info["population"] if g_info["population"] is not None else (
            int(pop_fallback) if pop_fallback is not None else None
        )

        if event_type == "gempa":
            mag = g_info["magnitude"]
            if mag is None:
                mag = _parse_float(grec.get("severity_value") or sev_data.get("severity"))
        else:
            mag = 0.0  # magnitudo tidak bermakna untuk banjir/siklon/gunung api

        depth = g_info["depth_km"]
        if depth is None:
            depth = _parse_float(grec.get("depth"))  # tetap None bila tidak ada; tidak diisi nilai karangan

        ev_id = grec.get("eventid") or grec.get("feature_id")
        source_id = f"{raw_et}_{ev_id}" if ev_id else ""

        if dt_utc is None or lat is None or lon is None or mag is None or not source_id:
            return None, "format_rusak", meta

        country = str(grec.get("country") or "").strip()
        region = country
        if not region:
            # GDACS mengosongkan country untuk gempa lepas pantai ("Earthquake off-shore at: ...").
            for s in (title, str(grec.get("htmldescription") or "")):
                m_in = re.search(r"\bin\s+([A-Z][^,.(]*?)(?:\s+\d{1,2}/\d|\s+at:|\s+from:|[,.(]|$)", s)
                if m_in:
                    region = m_in.group(1).strip()
                    break
            if not region and "off-shore" in f"{title} {grec.get('htmldescription') or ''}".lower():
                region = "Lepas pantai"
        meta["wilayah_parsed"] = bool(region)
        region = region or title.strip()

        mmi_max = None
        tsunami = "tsunami" in f"{title} {desc}".lower()
        alert_level = grec.get("alertlevel")
        severity = compute_severity(
            mag if event_type == "gempa" else None,
            mmi_max,
            tsunami,
            gdacs_alert=alert_level,
        )

    else:
        return None, "format_rusak", meta

    if dt_utc > now + timedelta(minutes=5):
        return None, "waktu_masa_depan", meta

    if not (ID_MIN_LAT <= lat <= ID_MAX_LAT and ID_MIN_LON <= lon <= ID_MAX_LON):
        return None, "luar_wilayah", meta

    clean = {
        "source": source,
        "source_id": str(source_id),
        "event_type": event_type,
        "event_time": dt_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "lat": round(float(lat), 5),
        "lon": round(float(lon), 5),
        "depth_km": round(float(depth), 2) if depth is not None else None,
        "magnitude": round(float(mag), 2),
        "region": str(region).strip(),
        "mmi_max": int(mmi_max) if mmi_max is not None else None,
        "tsunami": bool(tsunami),
        "severity": severity,
    }
    return clean, None, meta


def handle_transform(ch, method, properties, body):
    raw_msg = {}
    try:
        raw_msg = json.loads(body.decode("utf-8"))
        clean, reason, _ = transform_record(raw_msg)
        if reason is not None or clean is None:
            send_to_dlx(ch, raw_msg, reason=reason or "format_rusak", stage="transform")
            ch.basic_ack(delivery_tag=method.delivery_tag)
            return

        routing_key = f"clean.{clean['event_type']}.{clean['severity']}"
        in_headers = dict(properties.headers) if (properties and properties.headers) else {}
        publish_message(ch, EXCHANGE_CLEAN, routing_key=routing_key, payload=clean, headers=in_headers)
        ch.basic_ack(delivery_tag=method.delivery_tag)
    except Exception as exc:
        send_to_dlx(
            ch,
            raw_msg if raw_msg else {"raw_body": body.decode("utf-8", errors="replace")},
            reason=f"format_rusak: {exc}",
            stage="transform",
        )
        ch.basic_ack(delivery_tag=method.delivery_tag)


if __name__ == "__main__":
    start_consumer("q.transform", handle_transform, prefetch_count=20)
