from __future__ import annotations

import json
import os
import time

try:
    import pika
except ImportError:  # pragma: no cover - memungkinkan uji unit offline tanpa broker
    pika = None  # type: ignore[assignment]

EXCHANGE_JOBS = "kb.jobs"    # direct
EXCHANGE_RAW = "kb.raw"      # topic
EXCHANGE_CLEAN = "kb.clean"  # topic
EXCHANGE_DLX = "kb.dlx"      # fanout


def _require_pika():
    if pika is None:
        raise ImportError(
            "Paket 'pika' belum terpasang. Pasang dengan: pip install -r requirements.txt"
        )
    return pika


def get_connection(retries: int = 15, delay: float = 2.0) -> "pika.BlockingConnection":
    """Membuka koneksi TCP ke RabbitMQ dengan pembacaan env dinamis dan retry startup."""
    _pika = _require_pika()
    host = os.getenv("RABBITMQ_HOST", "localhost")
    port = int(os.getenv("RABBITMQ_PORT", "5672"))
    user = os.getenv("RABBITMQ_USER", "guest")
    password = os.getenv("RABBITMQ_PASS", "guest")

    credentials = _pika.PlainCredentials(user, password)
    params = _pika.ConnectionParameters(
        host=host,
        port=port,
        credentials=credentials,
        heartbeat=60,
        blocked_connection_timeout=300,
    )
    for attempt in range(1, retries + 1):
        try:
            return _pika.BlockingConnection(params)
        except _pika.exceptions.AMQPConnectionError:
            if attempt == retries:
                raise
            time.sleep(delay)


def setup_topology(channel: "pika.adapters.blocking_connection.BlockingChannel") -> None:
    """Mendeklarasikan 4 exchange, 8 queue, dan seluruh binding key sesuai kontrak."""
    channel.exchange_declare(exchange=EXCHANGE_JOBS, exchange_type="direct", durable=True)
    channel.exchange_declare(exchange=EXCHANGE_RAW, exchange_type="topic", durable=True)
    channel.exchange_declare(exchange=EXCHANGE_CLEAN, exchange_type="topic", durable=True)
    channel.exchange_declare(exchange=EXCHANGE_DLX, exchange_type="fanout", durable=True)

    # Dead-Letter Queue (fanout)
    channel.queue_declare(queue="q.dead", durable=True)
    channel.queue_bind(queue="q.dead", exchange=EXCHANGE_DLX, routing_key="")

    dlx_args = {"x-dead-letter-exchange": EXCHANGE_DLX}

    # Antrean Job Ekstraksi (direct routing per sumber)
    for src in ("bmkg", "usgs", "gdacs"):
        q_name = f"q.extract.{src}"
        channel.queue_declare(queue=q_name, durable=True, arguments=dlx_args)
        channel.queue_bind(queue=q_name, exchange=EXCHANGE_JOBS, routing_key=src)

    # Antrean Data Mentah (topic wildcard raw.# -> Transform & Archive paralel)
    for q_name in ("q.transform", "q.archive"):
        channel.queue_declare(queue=q_name, durable=True, arguments=dlx_args)
        channel.queue_bind(queue=q_name, exchange=EXCHANGE_RAW, routing_key="raw.#")

    # Antrean Data Bersih (clean.# -> Load, clean.*.tinggi -> Alert)
    channel.queue_declare(queue="q.load", durable=True, arguments=dlx_args)
    channel.queue_bind(queue="q.load", exchange=EXCHANGE_CLEAN, routing_key="clean.#")

    channel.queue_declare(queue="q.alert", durable=True, arguments=dlx_args)
    channel.queue_bind(queue="q.alert", exchange=EXCHANGE_CLEAN, routing_key="clean.*.tinggi")


def publish_message(
    channel: "pika.adapters.blocking_connection.BlockingChannel",
    exchange: str,
    routing_key: str,
    payload: dict,
    headers: dict | None = None,
) -> None:
    """Menerbitkan pesan JSON persisten (delivery_mode=2) dengan stempel waktu latensi."""
    _pika = _require_pika()
    msg_headers = dict(headers) if headers else {}
    msg_headers.setdefault("extracted_at_ms", int(time.time() * 1000))

    properties = _pika.BasicProperties(
        delivery_mode=2,
        content_type="application/json",
        headers=msg_headers,
    )
    channel.basic_publish(
        exchange=exchange,
        routing_key=routing_key,
        body=json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8"),
        properties=properties,
    )


def send_to_dlx(
    channel: "pika.adapters.blocking_connection.BlockingChannel",
    payload: dict,
    reason: str,
    stage: str,
) -> None:
    """Mengalihkan pesan ditolak atau gagal ke kb.dlx -> q.dead beserta alasan penolakan."""
    dlx_payload = {
        "rejected_stage": stage,
        "reason": reason,
        "rejected_at_ms": int(time.time() * 1000),
        "data": payload,
    }
    publish_message(channel, EXCHANGE_DLX, "", dlx_payload)


def start_consumer(
    queue_name: str,
    callback,
    prefetch_count: int = 20,
) -> None:
    """Menjalankan consumer dengan QoS prefetch terbatas dan manual acknowledgement."""
    conn = get_connection()
    ch = conn.channel()
    setup_topology(ch)
    ch.basic_qos(prefetch_count=prefetch_count)
    ch.basic_consume(queue=queue_name, on_message_callback=callback, auto_ack=False)
    print(f"[*] Worker aktif mendengarkan '{queue_name}' (prefetch={prefetch_count})...")
    try:
        ch.start_consuming()
    except KeyboardInterrupt:
        ch.stop_consuming()
    finally:
        if conn.is_open:
            conn.close()
