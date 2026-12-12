import ctypes
import os
import platform
import subprocess
import threading
import time
from pathlib import Path

import numpy as np
import pandas as pd
import psycopg2
import requests

from src.common.rabbitmq import (
    EXCHANGE_JOBS,
    get_connection,
    publish_message,
    setup_topology,
)
from src.load_worker import get_pg_config, load_record
from src.replay import replay_messages
from src.transform_worker import transform_record


def _rmq_api_base() -> str:
    return os.getenv("RABBITMQ_API", "http://localhost:15672/api")


def _rmq_auth() -> tuple[str, str]:
    return (os.getenv("RABBITMQ_USER", "guest"), os.getenv("RABBITMQ_PASS", "guest"))


def _detect_ram_gb() -> float | None:
    """Mendeteksi kapasitas RAM fisik pada Windows, Linux, dan macOS tanpa dependensi tambahan."""
    sys_name = platform.system()
    try:
        if sys_name == "Windows":
            class MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [
                    ("dwLength", ctypes.c_ulong),
                    ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong),
                    ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong),
                    ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong),
                    ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
                ]
            stat = MEMORYSTATUSEX()
            stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):
                return round(stat.ullTotalPhys / (1024**3), 2)
        elif sys_name == "Darwin":
            out = subprocess.check_output(["sysctl", "-n", "hw.memsize"], text=True).strip()
            return round(int(out) / (1024**3), 2)
        elif hasattr(os, "sysconf") and "SC_PAGE_SIZE" in os.sysconf_names:
            return round((os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")) / (1024**3), 2)
    except Exception:
        pass
    return None


def get_hardware_specs() -> dict:
    """Mencatat spesifikasi perangkat keras dan OS laptop pengujian (syarat PRD v2 G7)."""
    return {
        "os": f"{platform.system()} {platform.release()}",
        "machine": platform.machine(),
        "processor": platform.processor() or "N/A",
        "cpu_cores_logical": os.cpu_count(),
        "ram_gb": _detect_ram_gb(),
        "python_version": platform.python_version(),
    }


def set_scheduler_state(running: bool, compose_dir: str | Path = ".") -> None:
    """Menjeda/menyalakan kontainer scheduler agar job live tidak mencemari sesi benchmark."""
    action = "start" if running else "stop"
    subprocess.run(
        ["docker", "compose", action, "scheduler"],
        cwd=str(compose_dir),
        check=False,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )


def _rmq_api_get(path: str):
    resp = requests.get(f"{_rmq_api_base()}{path}", auth=_rmq_auth(), timeout=10)
    resp.raise_for_status()
    return resp.json()


def get_queue_depths(queue_names: list[str] | None = None) -> dict[str, dict]:
    queues = _rmq_api_get("/queues/%2F")
    out = {}
    for q in queues:
        name = q["name"]
        if queue_names is None or name in queue_names:
            out[name] = {
                "messages": q.get("messages", 0),
                "ready": q.get("messages_ready", 0),
                "unacked": q.get("messages_unacknowledged", 0),
                "consumers": q.get("consumers", 0),
            }
    return out


def get_realtime_ready_counts(queue_names: tuple[str, ...]) -> dict[str, int]:
    """Membaca jumlah pesan ready secara real-time via AMQP passive declare (tanpa jeda 5s HTTP API)."""
    conn = get_connection()
    try:
        ch = conn.channel()
        counts = {}
        for q in queue_names:
            res = ch.queue_declare(queue=q, passive=True)
            counts[q] = int(res.method.message_count)
        return counts
    finally:
        conn.close()


def purge_pipeline_queues() -> None:
    conn = get_connection()
    ch = conn.channel()
    setup_topology(ch)
    for q in ("q.extract.bmkg", "q.extract.usgs", "q.extract.gdacs", "q.transform", "q.archive", "q.load", "q.alert", "q.dead"):
        ch.queue_purge(queue=q)
    conn.close()


def reset_benchmark_tables() -> None:
    """Mengosongkan tabel target sebelum setiap iterasi benchmark agar pengukuran adil."""
    conn = psycopg2.connect(**get_pg_config())
    try:
        with conn, conn.cursor() as cur:
            cur.execute("TRUNCATE TABLE event_reports, events, raw_archive, alerts RESTART IDENTITY CASCADE;")
    finally:
        conn.close()


def _get_table_counts() -> tuple[int, int]:
    conn = psycopg2.connect(**get_pg_config())
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT (SELECT COUNT(*) FROM event_reports), (SELECT COUNT(*) FROM raw_archive);")
            row = cur.fetchone()
            return int(row[0]), int(row[1])
    finally:
        conn.close()


def fetch_db_metrics() -> dict:
    conn = psycopg2.connect(**get_pg_config())
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM events;")
            events_n = cur.fetchone()[0]
            cur.execute("SELECT COUNT(*) FROM event_reports;")
            reports_n = cur.fetchone()[0]
            cur.execute("SELECT latency_ms FROM event_reports WHERE latency_ms IS NOT NULL;")
            lats = [float(r[0]) for r in cur.fetchall()]
    finally:
        conn.close()

    if lats:
        arr = np.array(lats, dtype=float)
        return {
            "events": events_n,
            "reports": reports_n,
            "lat_mean_ms": round(float(np.mean(arr)), 2),
            "lat_p50_ms": round(float(np.percentile(arr, 50)), 2),
            "lat_p95_ms": round(float(np.percentile(arr, 95)), 2),
        }
    return {"events": events_n, "reports": reports_n, "lat_mean_ms": None, "lat_p50_ms": None, "lat_p95_ms": None}


def wait_until_drained(
    monitored_queues: tuple[str, ...] = ("q.transform", "q.archive", "q.load", "q.alert"),
    expected_min_reports: int | None = None,
    timeout_s: float = 300.0,
    poll_s: float = 0.2,
) -> tuple[float, int]:
    """
    Menunggu seluruh antrean pipeline benar-benar kosong menggunakan AMQP passive declare
    real-time ditambah verifikasi stabilisasi jumlah baris di PostgreSQL (bebas jeda 5s HTTP API).
    """
    t0 = time.perf_counter()
    max_depth = 0
    stable_ticks = 0
    last_db_counts = (-1, -1)

    conn = get_connection()
    ch = conn.channel()
    try:
        while (time.perf_counter() - t0) < timeout_s:
            ready_total = 0
            for q in monitored_queues:
                res = ch.queue_declare(queue=q, passive=True)
                ready_total += int(res.method.message_count)

            if ready_total > max_depth:
                max_depth = ready_total

            rep_n, arc_n = _get_table_counts()
            cur_db_counts = (rep_n, arc_n)

            meets_expected = (expected_min_reports is None) or (rep_n >= expected_min_reports)

            if ready_total == 0 and cur_db_counts == last_db_counts and meets_expected:
                stable_ticks += 1
                if stable_ticks >= 5:
                    # Pastikan tidak ada pesan unacked yang masih diproses consumer
                    try:
                        depths = get_queue_depths(list(monitored_queues))
                        unacked = sum(v["unacked"] for v in depths.values())
                        max_depth = max(max_depth, sum(v["messages"] for v in depths.values()))
                    except Exception:
                        unacked = 0
                    if unacked == 0:
                        return time.perf_counter() - t0, max_depth
            else:
                stable_ticks = 0

            last_db_counts = cur_db_counts
            time.sleep(poll_s)
    finally:
        conn.close()

    return time.perf_counter() - t0, max_depth


def scale_workers(n_pairs: int, compose_dir: str | Path = ".", scale_archive: bool = True) -> None:
    """Menskalakan transform-worker, load-worker (dan archive-worker) via Docker Compose."""
    cmd = [
        "docker", "compose", "up", "-d", "--no-recreate",
        "--scale", f"transform-worker={n_pairs}",
        "--scale", f"load-worker={n_pairs}",
    ]
    services = ["transform-worker", "load-worker"]
    if scale_archive:
        cmd.extend(["--scale", f"archive-worker={max(1, min(n_pairs, 4))}"])
        services.append("archive-worker")
    cmd.extend(services)
    subprocess.run(cmd, cwd=str(compose_dir), check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    time.sleep(2.5)


def run_scenario_1_sequential(
    messages: list[tuple[str, dict]],
    repeats: int = 3,
    compose_dir: str | Path = ".",
) -> list[dict]:
    """Skenario 1: Pipeline sekuensial tanpa broker (scheduler dijeda agar bebas gangguan)."""
    set_scheduler_state(False, compose_dir=compose_dir)
    purge_pipeline_queues()
    results = []
    for run in range(1, repeats + 1):
        reset_benchmark_tables()
        conn = psycopg2.connect(**get_pg_config())
        latencies = []
        valid_count = 0
        rejected_count = 0
        t0 = time.perf_counter()
        try:
            for _, payload in messages:
                rec_t0 = time.perf_counter()
                clean, reason, _ = transform_record(payload)
                if reason is not None or clean is None:
                    rejected_count += 1
                    continue
                valid_count += 1
                load_record(conn, clean, extracted_at_ms=int(time.time() * 1000))
                conn.commit()
                latencies.append((time.perf_counter() - rec_t0) * 1000.0)
        finally:
            conn.close()

        dur = max(time.perf_counter() - t0, 1e-6)
        arr = np.array(latencies, dtype=float) if latencies else np.array([0.0])
        results.append({
            "scenario": "S1_sekuensial",
            "config": "Sekuensial (tanpa broker)",
            "run": run,
            "total_input": len(messages),
            "valid_saved": valid_count,
            "rejected": rejected_count,
            "duration_s": round(dur, 3),
            "throughput_msg_s": round(len(messages) / dur, 2),
            "lat_mean_ms": round(float(np.mean(arr)), 2),
            "lat_p50_ms": round(float(np.percentile(arr, 50)), 2),
            "lat_p95_ms": round(float(np.percentile(arr, 95)), 2),
            "max_queue_depth": 0,
        })
    return results


def run_scenario_2_scaling(
    messages: list[tuple[str, dict]],
    worker_counts: tuple[int, ...] = (1, 2, 4, 8),
    expected_valid: int | None = None,
    repeats: int = 3,
    compose_dir: str | Path = ".",
) -> list[dict]:
    """Skenario 2: RabbitMQ 1, 2, 4, 8 pasang Transform+Load worker pada beban burst."""
    set_scheduler_state(False, compose_dir=compose_dir)
    results = []
    for n_w in worker_counts:
        scale_workers(n_w, compose_dir=compose_dir, scale_archive=True)
        for run in range(1, repeats + 1):
            purge_pipeline_queues()
            reset_benchmark_tables()
            t0 = time.perf_counter()
            replay_messages(messages, mode="burst")
            _, max_q = wait_until_drained(expected_min_reports=expected_valid)
            dur = max(time.perf_counter() - t0, 1e-6)
            dbm = fetch_db_metrics()
            results.append({
                "scenario": "S2_scaling_burst",
                "config": f"RabbitMQ ({n_w} pasang worker)",
                "workers": n_w,
                "run": run,
                "total_input": len(messages),
                "valid_saved": dbm["reports"],
                "events_merged": dbm["events"],
                "duration_s": round(dur, 3),
                "throughput_msg_s": round(len(messages) / dur, 2),
                "lat_mean_ms": dbm["lat_mean_ms"],
                "lat_p50_ms": dbm["lat_p50_ms"],
                "lat_p95_ms": dbm["lat_p95_ms"],
                "max_queue_depth": max_q,
            })
    return results


def run_scenario_3_steady(
    messages: list[tuple[str, dict]],
    rates: tuple[int, ...] = (10, 50, 200),
    sample_size: int = 400,
    repeats: int = 3,
    compose_dir: str | Path = ".",
) -> list[dict]:
    """Skenario 3: Beban tunak (steady state) 10, 50, 200 pesan/detik."""
    set_scheduler_state(False, compose_dir=compose_dir)
    scale_workers(2, compose_dir=compose_dir, scale_archive=True)
    subset = messages[:sample_size]
    results = []
    for rate in rates:
        for run in range(1, repeats + 1):
            purge_pipeline_queues()
            reset_benchmark_tables()
            t0 = time.perf_counter()
            replay_messages(subset, mode="steady", rate_per_sec=rate)
            _, max_q = wait_until_drained()
            dur = max(time.perf_counter() - t0, 1e-6)
            dbm = fetch_db_metrics()
            results.append({
                "scenario": "S3_steady_state",
                "config": f"Steady {rate} msg/s",
                "target_rate": rate,
                "run": run,
                "total_input": len(subset),
                "valid_saved": dbm["reports"],
                "duration_s": round(dur, 3),
                "throughput_msg_s": round(len(subset) / dur, 2),
                "lat_mean_ms": dbm["lat_mean_ms"],
                "lat_p50_ms": dbm["lat_p50_ms"],
                "lat_p95_ms": dbm["lat_p95_ms"],
                "max_queue_depth": max_q,
            })
    return results


def run_scenario_4_exchange_overhead(n_messages: int = 5000, repeats: int = 3) -> list[dict]:
    """Skenario 4: Perbandingan overhead routing Direct Exchange vs Topic Exchange wildcard."""
    results = []
    conn = get_connection()
    ch = conn.channel()
    ch.exchange_declare(exchange="bench.direct", exchange_type="direct", durable=False, auto_delete=True)
    ch.exchange_declare(exchange="bench.topic", exchange_type="topic", durable=False, auto_delete=True)
    ch.queue_declare(queue="q.bench.direct", durable=False, auto_delete=True)
    ch.queue_declare(queue="q.bench.topic.a", durable=False, auto_delete=True)
    ch.queue_declare(queue="q.bench.topic.b", durable=False, auto_delete=True)
    ch.queue_bind(queue="q.bench.direct", exchange="bench.direct", routing_key="gempa")
    ch.queue_bind(queue="q.bench.topic.a", exchange="bench.topic", routing_key="clean.#")
    ch.queue_bind(queue="q.bench.topic.b", exchange="bench.topic", routing_key="clean.*.tinggi")

    sample_payload = {"source": "bench", "event_type": "gempa", "severity": "tinggi"}
    try:
        for mode, ex, rk, check_q in [
            ("Direct Exchange", "bench.direct", "gempa", "q.bench.direct"),
            ("Topic Exchange (wildcard)", "bench.topic", "clean.gempa.tinggi", "q.bench.topic.b"),
        ]:
            for run in range(1, repeats + 1):
                ch.queue_purge("q.bench.direct")
                ch.queue_purge("q.bench.topic.a")
                ch.queue_purge("q.bench.topic.b")
                t0 = time.perf_counter()
                for _ in range(n_messages):
                    publish_message(ch, ex, rk, sample_payload)
                # Pastikan broker selesai merutekan seluruh pesan sebelum menghentikan stopwatch
                while ch.queue_declare(queue=check_q, passive=True).method.message_count < n_messages:
                    time.sleep(0.005)
                dur = max(time.perf_counter() - t0, 1e-6)
                results.append({
                    "scenario": "S4_exchange_overhead",
                    "config": mode,
                    "run": run,
                    "total_input": n_messages,
                    "duration_s": round(dur, 4),
                    "throughput_msg_s": round(n_messages / dur, 2),
                    "avg_routing_ms": round((dur / n_messages) * 1000.0, 4),
                })
    finally:
        for q in ("q.bench.direct", "q.bench.topic.a", "q.bench.topic.b"):
            try:
                ch.queue_delete(queue=q)
            except Exception:
                pass
        conn.close()
    return results


def run_scenario_5_fault_tolerance(
    messages: list[tuple[str, dict]],
    expected_valid: int,
    repeats: int = 3,
    compose_dir: str | Path = ".",
) -> list[dict]:
    """Skenario 5: Satu Load worker dimatikan paksa (docker kill) tepat di tengah pemrosesan."""
    set_scheduler_state(False, compose_dir=compose_dir)
    results = []
    for run in range(1, repeats + 1):
        scale_workers(2, compose_dir=compose_dir, scale_archive=True)
        purge_pipeline_queues()
        reset_benchmark_tables()

        killed_holder = {"cid": None}

        def _kill_mid_flight():
            time.sleep(0.25)
            ps = subprocess.run(
                ["docker", "compose", "ps", "-q", "--status", "running", "load-worker"],
                cwd=str(compose_dir), capture_output=True, text=True, check=False,
            )
            cids = [line.strip() for line in ps.stdout.splitlines() if line.strip()]
            if len(cids) >= 2:
                killed_holder["cid"] = cids[0]
                subprocess.run(
                    ["docker", "kill", cids[0]],
                    check=False, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                )

        killer = threading.Thread(target=_kill_mid_flight, daemon=True)
        t0 = time.perf_counter()
        killer.start()
        replay_messages(messages, mode="burst")
        killer.join(timeout=10.0)

        _, max_q = wait_until_drained(expected_min_reports=expected_valid)
        dur = max(time.perf_counter() - t0, 1e-6)
        dbm = fetch_db_metrics()
        lost = max(0, expected_valid - dbm["reports"])

        results.append({
            "scenario": "S5_fault_tolerance",
            "config": "Kill 1 dari 2 load-worker",
            "run": run,
            "expected_valid": expected_valid,
            "valid_saved": dbm["reports"],
            "lost_records": lost,
            "loss_pct": round((lost / expected_valid) * 100.0, 4) if expected_valid else 0.0,
            "duration_s": round(dur, 3),
            "killed_container": killed_holder["cid"][:12] if killed_holder["cid"] else "none",
        })

        scale_workers(2, compose_dir=compose_dir, scale_archive=True)
    return results


def run_scenario_6_slow_source(
    fast_messages: list[tuple[str, dict]],
    delay_s: float = 5.0,
    repeats: int = 3,
    compose_dir: str | Path = ".",
) -> list[dict]:
    """Skenario 6: Isolasi sumber API lambat (delay_s pada job BMKG tidak menahan sumber lain)."""
    set_scheduler_state(False, compose_dir=compose_dir)
    scale_workers(2, compose_dir=compose_dir, scale_archive=True)
    subset = fast_messages[:200]
    results = []
    for run in range(1, repeats + 1):
        purge_pipeline_queues()
        reset_benchmark_tables()

        conn = get_connection()
        ch = conn.channel()
        setup_topology(ch)
        publish_message(
            ch, EXCHANGE_JOBS, routing_key="bmkg",
            payload={"source": "bmkg", "mode": "slow_sim", "delay_s": delay_s},
        )
        conn.close()

        t0 = time.perf_counter()
        replay_messages(subset, mode="burst")
        _, max_q = wait_until_drained()
        fast_dur = max(time.perf_counter() - t0, 1e-6)
        dbm = fetch_db_metrics()

        results.append({
            "scenario": "S6_slow_source_isolation",
            "config": f"BMKG delay {delay_s}s vs jalur cepat",
            "run": run,
            "bmkg_delay_s": delay_s,
            "fast_batch_size": len(subset),
            "fast_batch_duration_s": round(fast_dur, 3),
            "fast_saved": dbm["reports"],
            "isolated": fast_dur < delay_s,
        })
        time.sleep(delay_s + 1.5)
        purge_pipeline_queues()
    return results


def summarize_results(rows: list[dict]) -> pd.DataFrame:
    """Merangkum rata-rata, nilai minimum, dan maksimum tiap skenario dari 3 pengulangan."""
    df = pd.DataFrame(rows)
    if df.empty:
        return df
    numeric_cols = [
        c for c in (
            "duration_s", "throughput_msg_s", "lat_p50_ms", "lat_p95_ms",
            "max_queue_depth", "lost_records", "fast_batch_duration_s", "avg_routing_ms",
        )
        if c in df.columns
    ]
    agg = df.groupby(["scenario", "config"])[numeric_cols].agg(["mean", "min", "max"])
    agg.columns = ["_".join(col).strip("_") for col in agg.columns.values]
    return agg.reset_index()


def build_dashboard_benchmark_rows(df: pd.DataFrame) -> list[dict]:
    """Mengonversi hasil mentah benchmark.csv (3x pengulangan) ke skema BenchmarkRow dashboard."""
    if df.empty or "scenario" not in df.columns:
        return []

    rows_out: list[dict] = []
    scenario_meta = {
        "S1_sekuensial": (1, "Pipeline Sekuensial (Tanpa Broker)", "1 proses monolitik",
                          "Latensi per pesan terendah tanpa lompatan AMQP; terbatas eksekusi sekuensial."),
        "S2_scaling_burst": (2, None, None,
                             "Skalabilitas horizontal worker Transform+Load pada beban burst nyata Docker."),
        "S3_steady_state": (3, None, None,
                            "Latensi end-to-end terukur pada laju masukan konstan."),
        "S4_exchange_overhead": (4, "Perbandingan Direct vs Topic Exchange",
                                 "bench.direct vs bench.topic (wildcard)",
                                 "Overhead routing topic wildcard sangat kecil (<0.1 ms/pesan) dengan fleksibilitas multi-konsumen."),
        "S5_fault_tolerance": (5, "Ketahanan Worker (Kill Load Worker)",
                               "docker kill 1 load-worker di tengah proses",
                               "Pesan unacked otomatis requeue ke worker sehat; uq_source_report mencegah duplikasi."),
        "S6_slow_source_isolation": (6, "Isolasi Sumber API Lambat",
                                     "delay_s=5.0s pada extract-bmkg",
                                     "Jeda pada satu sumber terisolasi di antrean masing-masing tanpa memblokir jalur lain."),
    }

    for (scen, cfg), grp in df.groupby(["scenario", "config"], sort=False):
        if scen == "S4_exchange_overhead":
            continue
        sid, default_name, default_param, notes = scenario_meta.get(scen, (0, cfg, cfg, ""))
        name = default_name or str(cfg)
        param = default_param or str(cfg)
        if scen == "S2_scaling_burst":
            w = int(grp["workers"].iloc[0]) if "workers" in grp and pd.notna(grp["workers"].iloc[0]) else 1
            name = f"RabbitMQ Burst ({w} Pasang Worker)"
            param = f"{w} Transform + {w} Load worker"
        elif scen == "S3_steady_state":
            rate = int(grp["target_rate"].iloc[0]) if "target_rate" in grp and pd.notna(grp["target_rate"].iloc[0]) else 0
            name = f"Beban Tunak ({rate} pesan/detik)"
            param = f"rate={rate} msg/s"

        dur_col = "fast_batch_duration_s" if (scen == "S6_slow_source_isolation" and "fast_batch_duration_s" in grp) else "duration_s"
        avg_dur = round(float(grp[dur_col].mean()), 3) if dur_col in grp and grp[dur_col].notna().any() else 0.0
        avg_tput = round(float(grp["throughput_msg_s"].mean()), 1) if "throughput_msg_s" in grp and grp["throughput_msg_s"].notna().any() else 0.0
        p50 = round(float(grp["lat_p50_ms"].mean()), 2) if "lat_p50_ms" in grp and grp["lat_p50_ms"].notna().any() else 0.0
        p95 = round(float(grp["lat_p95_ms"].mean()), 2) if "lat_p95_ms" in grp and grp["lat_p95_ms"].notna().any() else 0.0
        max_q = int(grp["max_queue_depth"].max()) if "max_queue_depth" in grp and grp["max_queue_depth"].notna().any() else 0
        lost = int(grp["lost_records"].sum()) if "lost_records" in grp and grp["lost_records"].notna().any() else 0

        rows_out.append({
            "scenario_id": sid,
            "scenario_name": name,
            "parameter": param,
            "trials": int(len(grp)),
            "avg_duration_s": avg_dur,
            "avg_throughput_msg_s": avg_tput,
            "p50_latency_ms": p50,
            "p95_latency_ms": p95,
            "max_queue_depth": max_q,
            "lost_messages": lost,
            "notes": notes,
        })

    # Ringkas S4 menjadi 1 baris komparatif untuk dashboard
    df_s4 = df[df["scenario"] == "S4_exchange_overhead"]
    if not df_s4.empty:
        avg_dur = round(float(df_s4["duration_s"].mean()), 4)
        avg_tput = round(float(df_s4["throughput_msg_s"].mean()), 1)
        avg_rt = round(float(df_s4["avg_routing_ms"].mean()), 4) if "avg_routing_ms" in df_s4 else 0.0
        rows_out.append({
            "scenario_id": 4,
            "scenario_name": "Perbandingan Direct vs Topic Exchange",
            "parameter": "bench.direct vs bench.topic (wildcard)",
            "trials": int(len(df_s4) // 2) or len(df_s4),
            "avg_duration_s": avg_dur,
            "avg_throughput_msg_s": avg_tput,
            "p50_latency_ms": avg_rt,
            "p95_latency_ms": avg_rt,
            "max_queue_depth": 0,
            "lost_messages": 0,
            "notes": "Selisih routing Direct vs Topic wildcard terukur langsung pada broker RabbitMQ lokal.",
        })

    rows_out.sort(key=lambda r: (r["scenario_id"], r["scenario_name"]))
    return rows_out
