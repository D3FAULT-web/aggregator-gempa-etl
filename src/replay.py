import argparse
import json
import time
from pathlib import Path

from src.common.rabbitmq import (
    EXCHANGE_RAW,
    get_connection,
    publish_message,
    setup_topology,
)
from src.extract_worker import (
    parse_bmkg_arsip_json,
    parse_gdacs_geojson,
    parse_gdacs_xml,
    parse_usgs_csv,
)

DEFAULT_DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "raw"


def load_raw_messages(
    data_dir: str | Path = DEFAULT_DATA_DIR,
    sources: list[str] | None = None,
    limit: int | None = None,
    include_samples: bool = False,
) -> list[tuple[str, dict]]:
    """
    Membaca berkas dataset historis 2 tahun di data/raw/ menjadi daftar (routing_key, payload).
    Secara default melewati berkas *_sample.* (bmkg_live_sample.json, gdacs_rss_sample.xml)
    agar replay historis tepat memuat 7.576 rekaman 2 tahun (BMKG + USGS + GDACS).
    """
    data_path = Path(data_dir)
    selected = {s.lower() for s in sources} if sources else {"bmkg", "usgs", "gdacs"}
    messages: list[tuple[str, dict]] = []

    if not data_path.exists():
        raise FileNotFoundError(f"Direktori dataset tidak ditemukan: {data_path}")

    for fp in sorted(data_path.iterdir()):
        if not fp.is_file() or fp.name.startswith("."):
            continue
        name_low = fp.name.lower()
        ext = fp.suffix.lower()
        if not include_samples and "sample" in name_low:
            continue

        if "bmkg" in name_low and "bmkg" in selected and ext == ".json":
            recs = parse_bmkg_arsip_json(fp.read_text(encoding="utf-8-sig"))
            for r in recs:
                messages.append(("raw.bmkg.json", {"source": "bmkg", "format": "json", "raw_record": r}))

        elif "usgs" in name_low and "usgs" in selected and ext == ".csv":
            recs = parse_usgs_csv(fp.read_text(encoding="utf-8-sig"))
            for r in recs:
                messages.append(("raw.usgs.csv", {"source": "usgs", "format": "csv", "raw_record": r}))

        elif "gdacs" in name_low and "gdacs" in selected:
            if ext in (".geojson", ".json"):
                recs = parse_gdacs_geojson(fp.read_text(encoding="utf-8-sig"))
                for r in recs:
                    messages.append(("raw.gdacs.geojson", {"source": "gdacs", "format": "geojson", "raw_record": r}))
            elif ext == ".xml":
                recs = parse_gdacs_xml(fp.read_text(encoding="utf-8", errors="replace"))
                for r in recs:
                    messages.append(("raw.gdacs.xml", {"source": "gdacs", "format": "xml", "raw_record": r}))

    if limit is not None and limit > 0:
        messages = messages[:limit]
    return messages


def replay_messages(
    messages: list[tuple[str, dict]],
    mode: str = "burst",
    rate_per_sec: float = 50.0,
) -> dict:
    """Memutar ulang pesan ke exchange kb.raw dalam mode burst atau laju tetap (steady)."""
    conn = get_connection()
    ch = conn.channel()
    setup_topology(ch)

    t0 = time.perf_counter()
    sent = 0
    interval = (1.0 / rate_per_sec) if (mode == "steady" and rate_per_sec > 0) else 0.0

    try:
        for idx, (routing_key, payload) in enumerate(messages):
            publish_message(
                ch,
                EXCHANGE_RAW,
                routing_key=routing_key,
                payload=payload,
                headers={"extracted_at_ms": int(time.time() * 1000)},
            )
            sent += 1
            if interval > 0:
                target = t0 + (idx + 1) * interval
                sleep_time = target - time.perf_counter()
                if sleep_time > 0:
                    time.sleep(sleep_time)
    finally:
        if conn.is_open:
            conn.close()

    elapsed = max(time.perf_counter() - t0, 1e-6)
    return {
        "mode": mode,
        "target_rate": rate_per_sec if mode == "steady" else None,
        "sent": sent,
        "elapsed_s": round(elapsed, 4),
        "actual_rate_msg_s": round(sent / elapsed, 2),
    }


def replay_dataset(
    mode: str = "burst",
    rate: float = 50.0,
    source: str = "all",
    limit: int | None = None,
    data_dir: str | Path = DEFAULT_DATA_DIR,
) -> dict:
    """Alias ramah-CLI untuk memutar ulang dataset 2 tahun ke kb.raw."""
    sources = None if source == "all" else [source]
    msgs = load_raw_messages(data_dir=data_dir, sources=sources, limit=limit)
    return replay_messages(msgs, mode=mode, rate_per_sec=rate)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Traffic Generator / Replay Dataset 2 Tahun ke kb.raw")
    parser.add_argument("--data-dir", default=str(DEFAULT_DATA_DIR))
    parser.add_argument("--mode", choices=["burst", "steady"], default="burst")
    parser.add_argument("--rate", type=float, default=50.0, help="Laju pesan/detik pada mode steady")
    parser.add_argument("--sources", nargs="*", default=None, help="Filter sumber: bmkg usgs gdacs")
    parser.add_argument("--limit", type=int, default=None)
    args = parser.parse_args()

    msgs = load_raw_messages(args.data_dir, sources=args.sources, limit=args.limit)
    print(f"[Replay] Memuat {len(msgs)} pesan dari '{args.data_dir}' (mode={args.mode})...")
    stats = replay_messages(msgs, mode=args.mode, rate_per_sec=args.rate)
    print(f"[Replay] Selesai: {json.dumps(stats)}")
