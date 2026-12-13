import json
import os
import time
from datetime import datetime, timezone
try:
    import psycopg2
except ImportError:  # pragma: no cover - memungkinkan impor modul offline tanpa PostgreSQL
    psycopg2 = None  # type: ignore[assignment]

from src.common.rabbitmq import send_to_dlx, start_consumer
from src.transform_worker import haversine_km, match_score

SEVERITY_RANK = {"rendah": 1, "sedang": 2, "tinggi": 3}

MAX_TIME_DIFF_SEC = 120.0
MAX_DIST_KM = 150.0
MAX_MAG_DIFF = 0.8

_PG_CONN = None


def get_pg_config() -> dict:
    return {
        "host": os.getenv("POSTGRES_HOST", "localhost"),
        "port": int(os.getenv("POSTGRES_PORT", "5432")),
        "dbname": os.getenv("POSTGRES_DB", "gempa_etl"),
        "user": os.getenv("POSTGRES_USER", "postgres"),
        "password": os.getenv("POSTGRES_PASSWORD", "postgrespassword"),
    }


def get_pg_conn():
    """Mempertahankan satu koneksi PostgreSQL persisten per worker dengan auto-reconnect."""
    global _PG_CONN
    if psycopg2 is None:
        raise ImportError("Paket 'psycopg2-binary' belum terpasang. Pasang dengan: pip install -r requirements.txt")
    if _PG_CONN is None or _PG_CONN.closed:
        _PG_CONN = psycopg2.connect(**get_pg_config())
    return _PG_CONN


def _close_pg_conn():
    global _PG_CONN
    if _PG_CONN is not None:
        try:
            _PG_CONN.close()
        except Exception:
            pass
        _PG_CONN = None


def _lock_window(cur, event_dt: datetime) -> None:
    """
    Mengakuisisi PostgreSQL transaction advisory lock pada jendela waktu 10 menit
    secara terurut untuk mencegah race condition dan deadlock antar Load worker paralel.
    """
    epoch_sec = int(event_dt.timestamp())
    bucket = epoch_sec // 600
    rem = epoch_sec % 600
    keys = [bucket]
    if rem <= int(MAX_TIME_DIFF_SEC):
        keys.append(bucket - 1)
    elif rem >= 600 - int(MAX_TIME_DIFF_SEC):
        keys.append(bucket + 1)

    for k in sorted(set(keys)):
        cur.execute("SELECT pg_advisory_xact_lock(%s);", (int(k),))


def _parse_iso_utc(ts_str: str) -> datetime:
    dt = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def load_record(conn, data: dict, extracted_at_ms: int | float | None = None) -> dict:
    """
    Menyimpan satu rekaman terstandar ke PostgreSQL (events & event_reports)
    secara idempoten dengan entity matching Haversine khusus antar-lembaga gempa.
    """
    source = str(data["source"])[:20]
    source_id = str(data["source_id"])[:100]
    event_type = str(data.get("event_type", "gempa")).lower()
    event_dt = _parse_iso_utc(data["event_time"])
    lat = float(data["lat"])
    lon = float(data["lon"])
    depth_km = float(data["depth_km"]) if data.get("depth_km") is not None else None
    magnitude = float(data["magnitude"]) if data.get("magnitude") is not None else 0.0
    region = data.get("region")
    mmi_max = int(data["mmi_max"]) if data.get("mmi_max") is not None else None
    tsunami = bool(data.get("tsunami", False))
    severity = str(data.get("severity", "rendah")).lower()
    if severity not in SEVERITY_RANK:
        severity = "rendah"

    latency_ms = None
    if extracted_at_ms is not None:
        try:
            latency_ms = max(0.0, (time.time() * 1000.0) - float(extracted_at_ms))
        except (TypeError, ValueError):
            latency_ms = None

    with conn.cursor() as cur:
        _lock_window(cur, event_dt)

        cur.execute(
            "SELECT event_id FROM event_reports WHERE source = %s AND source_id = %s;",
            (source, source_id),
        )
        existing = cur.fetchone()
        if existing is not None:
            return {"event_id": existing[0], "inserted": False, "matched": False}

        matched_event_id = None
        matched_row = None

        if event_type == "gempa":
            cur.execute(
                """
                SELECT e.event_id, e.event_time, e.lat, e.lon, e.magnitude,
                       e.mmi_max, e.tsunami, e.severity
                FROM events e
                WHERE e.event_time BETWEEN (%s::timestamptz - INTERVAL '120 seconds')
                                       AND (%s::timestamptz + INTERVAL '120 seconds')
                  AND NOT EXISTS (
                      SELECT 1 FROM event_reports er
                      WHERE er.event_id = e.event_id AND er.source = %s
                  )
                  AND NOT EXISTS (
                      SELECT 1 FROM event_reports er2
                      WHERE er2.event_id = e.event_id
                        AND er2.source = 'gdacs'
                        AND er2.source_id !~ '^EQ_'
                  );
                """,
                (event_dt, event_dt, source),
            )
            candidates = cur.fetchall()
            best_score = None
            for row in candidates:
                c_id, c_time, c_lat, c_lon, c_mag, c_mmi, c_tsu, c_sev = row
                dt_sec = abs((event_dt - c_time).total_seconds())
                if dt_sec > MAX_TIME_DIFF_SEC:
                    continue
                dmag = abs(magnitude - float(c_mag))
                if dmag > MAX_MAG_DIFF:
                    continue
                dist = haversine_km(lat, lon, float(c_lat), float(c_lon))
                if dist > MAX_DIST_KM:
                    continue
                score = match_score(dt_sec, dist, dmag)
                if best_score is None or score < best_score:
                    best_score = score
                    matched_event_id = c_id
                    matched_row = row

        if matched_event_id is None:
            cur.execute(
                """
                INSERT INTO events (
                    event_time, lat, lon, depth_km, magnitude,
                    region, mmi_max, tsunami, severity, source_count
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 1)
                RETURNING event_id;
                """,
                (
                    event_dt, lat, lon, depth_km, magnitude,
                    region, mmi_max, tsunami, severity,
                ),
            )
            event_id = cur.fetchone()[0]
            was_matched = False
        else:
            event_id = matched_event_id
            was_matched = True

        cur.execute(
            """
            INSERT INTO event_reports (
                event_id, source, source_id, event_time, lat, lon,
                depth_km, magnitude, region, mmi_max, latency_ms
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (source, source_id) DO NOTHING
            RETURNING report_id;
            """,
            (
                event_id, source, source_id, event_dt, lat, lon,
                depth_km, magnitude, region, mmi_max, latency_ms,
            ),
        )
        rep = cur.fetchone()
        inserted = rep is not None

        if was_matched and inserted and matched_row is not None:
            _, _, _, _, _, c_mmi, c_tsu, c_sev = matched_row
            new_mmi = max([x for x in (c_mmi, mmi_max) if x is not None], default=None)
            new_tsunami = bool(c_tsu or tsunami)
            new_sev = severity if SEVERITY_RANK[severity] > SEVERITY_RANK.get(c_sev, 1) else c_sev
            cur.execute(
                """
                UPDATE events
                SET source_count = (
                        SELECT COUNT(DISTINCT source) FROM event_reports WHERE event_id = %s
                    ),
                    mmi_max = %s,
                    tsunami = %s,
                    severity = %s,
                    updated_at = NOW()
                WHERE event_id = %s;
                """,
                (event_id, new_mmi, new_tsunami, new_sev, event_id),
            )

    return {"event_id": event_id, "inserted": inserted, "matched": was_matched}


def handle_load(ch, method, properties, body):
    data = {}
    try:
        data = json.loads(body.decode("utf-8"))
        headers = properties.headers if (properties and properties.headers) else {}
        extracted_at_ms = headers.get("extracted_at_ms")

        try:
            conn = get_pg_conn()
            load_record(conn, data, extracted_at_ms=extracted_at_ms)
            conn.commit()
        except (psycopg2.OperationalError, psycopg2.InterfaceError):
            _close_pg_conn()
            conn = get_pg_conn()
            load_record(conn, data, extracted_at_ms=extracted_at_ms)
            conn.commit()

        ch.basic_ack(delivery_tag=method.delivery_tag)
    except (psycopg2.OperationalError, psycopg2.InterfaceError) as exc:
        # DB tidak tersedia (bukan data rusak): kembalikan ke antrean agar tidak hilang ke q.dead.
        _close_pg_conn()
        print(f"[Load] PostgreSQL tidak tersedia, pesan dikembalikan ke antrean: {exc}")
        time.sleep(2)
        ch.basic_nack(delivery_tag=method.delivery_tag, requeue=True)
    except Exception as exc:
        if _PG_CONN is not None and not _PG_CONN.closed:
            try:
                _PG_CONN.rollback()
            except Exception:
                _close_pg_conn()
        send_to_dlx(
            ch,
            data if data else {"raw_body": body.decode("utf-8", errors="replace")},
            reason=str(exc),
            stage="load",
        )
        ch.basic_ack(delivery_tag=method.delivery_tag)


if __name__ == "__main__":
    try:
        start_consumer("q.load", handle_load, prefetch_count=20)
    finally:
        _close_pg_conn()
