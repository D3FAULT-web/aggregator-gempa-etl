from datetime import datetime, timezone
from apscheduler.schedulers.blocking import BlockingScheduler
from src.common.rabbitmq import (
    EXCHANGE_JOBS,
    get_connection,
    publish_message,
    setup_topology,
)


def dispatch_job(source: str) -> None:
    conn = get_connection()
    try:
        ch = conn.channel()
        setup_topology(ch)
        job_payload = {
            "source": source,
            "triggered_at": datetime.now(timezone.utc).isoformat(),
            "mode": "periodic",
        }
        publish_message(ch, EXCHANGE_JOBS, routing_key=source, payload=job_payload)
        print(f"[Scheduler] Job '{source}' diterbitkan pada {job_payload['triggered_at']}")
    finally:
        conn.close()


if __name__ == "__main__":
    # Pastikan seluruh topologi RabbitMQ terbentuk saat scheduler menyala
    init_conn = get_connection()
    setup_topology(init_conn.channel())
    init_conn.close()

    # Picu 1 siklus awal langsung saat startup agar sistem segera aktif tanpa menunggu 5 menit
    for src in ("bmkg", "usgs", "gdacs"):
        dispatch_job(src)

    scheduler = BlockingScheduler(timezone="UTC")
    scheduler.add_job(dispatch_job, "interval", minutes=5, args=["bmkg"], id="job_bmkg")
    scheduler.add_job(dispatch_job, "interval", minutes=10, args=["usgs"], id="job_usgs")
    scheduler.add_job(dispatch_job, "interval", minutes=15, args=["gdacs"], id="job_gdacs")

    print("[Scheduler] APScheduler berjalan (BMKG: 5m, USGS: 10m, GDACS: 15m)...")
    scheduler.start()
