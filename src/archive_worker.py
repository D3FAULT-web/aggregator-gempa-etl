import json
import os
import time
try:
    import psycopg2
    from psycopg2.extras import Json
except ImportError:  # pragma: no cover - memungkinkan impor modul offline tanpa PostgreSQL
    psycopg2 = None  # type: ignore[assignment]
    Json = None  # type: ignore[assignment]

from src.common.rabbitmq import send_to_dlx, start_consumer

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


def archive_raw(conn, source: str, fmt: str, payload: dict) -> None:
    """Menyimpan salinan pesan mentah JSONB ke tabel raw_archive (skema db/init.sql)."""
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO raw_archive (source, format, payload)
            VALUES (%s, %s, %s);
            """,
            (source, fmt, Json(payload)),
        )


def handle_archive(ch, method, properties, body):
    data = {}
    try:
        data = json.loads(body.decode("utf-8"))
        source = str(data.get("source", "unknown"))[:20]
        fmt = str(data.get("format", "unknown"))[:20]
        raw_payload = data.get("raw_record", data)

        try:
            conn = get_pg_conn()
            archive_raw(conn, source, fmt, raw_payload)
            conn.commit()
        except (psycopg2.OperationalError, psycopg2.InterfaceError):
            _close_pg_conn()
            conn = get_pg_conn()
            archive_raw(conn, source, fmt, raw_payload)
            conn.commit()

        ch.basic_ack(delivery_tag=method.delivery_tag)
    except (psycopg2.OperationalError, psycopg2.InterfaceError) as exc:
        # DB tidak tersedia (bukan data rusak): kembalikan ke antrean agar tidak hilang ke q.dead.
        _close_pg_conn()
        print(f"[Archive] PostgreSQL tidak tersedia, pesan dikembalikan ke antrean: {exc}")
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
            stage="archive",
        )
        ch.basic_ack(delivery_tag=method.delivery_tag)


if __name__ == "__main__":
    try:
        start_consumer("q.archive", handle_archive, prefetch_count=50)
    finally:
        _close_pg_conn()
