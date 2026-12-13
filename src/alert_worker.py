import json
import os
import time
try:
    import psycopg2
except ImportError:  # pragma: no cover - memungkinkan impor modul offline tanpa PostgreSQL
    psycopg2 = None  # type: ignore[assignment]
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


def _insert_alert(conn, data: dict) -> None:
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO alerts (source, source_id, event_time, magnitude, region, severity)
            VALUES (%s, %s, %s, %s, %s, %s)
            ON CONFLICT (source, source_id) DO NOTHING;
            """,
            (
                data["source"],
                data["source_id"],
                data["event_time"],
                data.get("magnitude"),
                data.get("region"),
                data.get("severity", "tinggi"),
            ),
        )


def handle_alert(ch, method, properties, body):
    data = {}
    try:
        data = json.loads(body.decode("utf-8"))
        try:
            conn = get_pg_conn()
            _insert_alert(conn, data)
            conn.commit()
        except (psycopg2.OperationalError, psycopg2.InterfaceError):
            _close_pg_conn()
            conn = get_pg_conn()
            _insert_alert(conn, data)
            conn.commit()

        ch.basic_ack(delivery_tag=method.delivery_tag)
        print(
            f"[Alert] Tersimpan peringatan tinggi: {data['source']} "
            f"({data['source_id']}) M={data.get('magnitude')}"
        )
    except (psycopg2.OperationalError, psycopg2.InterfaceError) as exc:
        # DB tidak tersedia (bukan data rusak): kembalikan ke antrean agar tidak hilang ke q.dead.
        _close_pg_conn()
        print(f"[Alert] PostgreSQL tidak tersedia, pesan dikembalikan ke antrean: {exc}")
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
            stage="alert",
        )
        ch.basic_ack(delivery_tag=method.delivery_tag)


if __name__ == "__main__":
    try:
        start_consumer("q.alert", handle_alert, prefetch_count=20)
    finally:
        _close_pg_conn()
