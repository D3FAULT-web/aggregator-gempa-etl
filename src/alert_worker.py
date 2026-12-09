import json
import os
import psycopg2
from src.common.rabbitmq import send_to_dlx, start_consumer

PG_CONFIG = {
    "host": os.getenv("POSTGRES_HOST", "localhost"),
    "port": int(os.getenv("POSTGRES_PORT", "5432")),
    "dbname": os.getenv("POSTGRES_DB", "gempa_etl"),
    "user": os.getenv("POSTGRES_USER", "postgres"),
    "password": os.getenv("POSTGRES_PASSWORD", "postgrespassword"),
}


def handle_alert(ch, method, properties, body):
    data = json.loads(body.decode("utf-8"))
    conn = psycopg2.connect(**PG_CONFIG)
    try:
        with conn, conn.cursor() as cur:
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
        # Kirim manual ack hanya setelah transaksi PostgreSQL commit
        ch.basic_ack(delivery_tag=method.delivery_tag)
        print(f"[Alert] Tersimpan peringatan tinggi: {data['source']} ({data['source_id']}) M={data.get('magnitude')}")
    except Exception as exc:
        send_to_dlx(ch, data, reason=str(exc), stage="alert")
        ch.basic_ack(delivery_tag=method.delivery_tag)
    finally:
        conn.close()


if __name__ == "__main__":
    start_consumer("q.alert", handle_alert, prefetch_count=20)
