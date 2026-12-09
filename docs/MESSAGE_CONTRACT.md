# Kontrak Pesan JSON & Header AMQP Antar-Worker

Seluruh pesan yang dikirim melalui RabbitMQ wajib menggunakan `content_type="application/json"` dan `delivery_mode=2` (persistent).

## 1. Header AMQP Wajib (Pelacakan Latensi End-to-End)
Setiap pesan yang keluar dari `Extract Worker` atau `Traffic Generator` wajib menyertakan header berikut dan meneruskannya hingga tahap `Load`:
```json
{
  "extracted_at_ms": 1733110000123
}

## 2. Kanal `kb.jobs` (Direct Exchange: Scheduler -> Extract)
- **Routing Key:** `bmkg` | `usgs` | `gdacs`
- **Payload JSON:**
```json
{
  "source": "bmkg",
  "triggered_at": "2026-12-10T04:00:00+00:00",
  "mode": "periodic"
}

## 3. Kanal `kb.raw` (Topic Exchange: Extract -> Transform & Archive)
- **Routing Key:** `raw.<sumber>.<format>` (contoh: `raw.bmkg.json`, `raw.usgs.csv`, `raw.gdacs.geojson`, `raw.gdacs.xml`)
- **Payload JSON:**
```json
{
  "source": "bmkg",
  "format": "json",
  "raw_record": {
    "DateTime": "2025-05-01T03:20:30+00:00",
    "Coordinates": "-8.12,112.45",
    "Magnitude": "5.4",
    "Kedalaman": "10 km",
    "Wilayah": "Pusat gempa berada di laut 84 km BaratDaya Kabupaten Malang",
    "Dirasakan": "III-IV Malang, II Blitar"
  }
}

## 4. Kanal `kb.clean` (Topic Exchange: Transform -> Load & Alert)
- **Routing Key:** `clean.<jenis>.<tingkat>` (contoh: `clean.gempa.tinggi`, `clean.gempa.sedang`, `clean.gempa.rendah`)
- **Aturan Tipe Data Wajib:**
  - `event_time`: String ISO-8601 zona waktu UTC (`YYYY-MM-DDTHH:MM:SSZ`).
  - `lat`, `lon`, `depth_km`, `magnitude`: float (desimal).
  - `mmi_max`: int (1–12) atau `null` jika tidak tersedia (USGS/GDACS).
  - `tsunami`: boolean (`true` / `false`).
  - `severity`: String huruf kecil tepat salah satu dari `"rendah"`, `"sedang"`, atau `"tinggi"`.
- **Payload JSON:**
```json
{
  "source": "bmkg",
  "source_id": "20250501102030",
  "event_type": "gempa",
  "event_time": "2025-05-01T03:20:30Z",
  "lat": -8.12,
  "lon": 112.45,
  "depth_km": 10.0,
  "magnitude": 5.4,
  "region": "84 km Barat Daya Kabupaten Malang (Laut)",
  "mmi_max": 4,
  "tsunami": false,
  "severity": "sedang"
}

## 5. Kanal `kb.dlx` (Fanout Exchange: Transform / Load / Alert -> q.dead)
- **Routing Key:** `""` (string kosong)
- **Payload JSON:**
```json
{
  "rejected_stage": "transform",
  "reason": "future_timestamp_or_out_of_indonesia_bbox",
  "rejected_at_ms": 1733110000456,
  "data": { "...": "salinan payload asli yang ditolak" }
}
