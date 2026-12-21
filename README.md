# Sistem Aggregator Data Gempa Bumi (BMKG, USGS, GDACS) — v3.1 Hybrid

Proyek Ujian Akhir Semester (UAS) Mata Kuliah **Komputasi Berbasis Jaringan** — Program Studi S2 Informatika, Fakultas Teknik, Universitas Negeri Surabaya (2026).

Versi **v3.1 Hybrid** menggabungkan seluruh penyempurnaan pipeline ETL, pengujian otomatis, benchmark 6 skenario, dan dashboard web interaktif:
- **Dataset Asli 2 Tahun Siap Pakai (`data/raw/`)**: 7.576 rekaman nyata (2.084 BMKG arsip `darcien/gempa_bumi`, 5.073 USGS CSV, 419 GDACS GeoJSON) + 15 sampel BMKG live & 321 item GDACS RSS XML.
- **Worker Berkinerja Tinggi (`src/`)**: Koneksi PostgreSQL persisten dengan *auto-reconnect*, *ordered 10-minute advisory lock*, normalisasi NLP 2 bahasa (Indonesia & Inggris), validasi 4 alasan DLX, dan idempotensi ketat (`uq_source_report`).
- **Uji Unit Terverifikasi (`tests/test_pipeline.py`)**: Menguji 5 parser multiformat, 4 aturan NLP, kontrak pesan & DLX, *geospatial lock order*, dan *smoke test* seluruh 7.576 rekaman nyata secara luring (offline).
- **Benchmark Nyata 6 Skenario di Docker (`src/bench.py` & Notebook 04)**: S1 Sekuensial, S2 Skalabilitas 1/2/4/8 pasang worker, S3 Beban Tunak (10/50/200 msg/s), S4 Direct vs Topic terisolasi, S5 `docker kill` load-worker, dan S6 isolasi sumber API lambat.
- **Dashboard Web Interaktif Siap Vercel (`dashboard/`)**: React + Vite + Tailwind + skrip `scripts/export_snapshot.py` untuk mengekspor data & benchmark nyata dari PostgreSQL lokal ke Vercel.

## Tim Pengembang (Kelompok 4)

| Nama | NIM | Peran |
| :--- | :--- | :--- |
| Oky Dwi Prasetyo | 26051905034 | Ketua: Arsitektur, Messaging RabbitMQ, Scheduler, Alert Worker, & Benchmark (S1–S6) |
| Calycha Irmalia Kurniasari | 26051905016 | Anggota 1: Extract Worker Multiformat, Dataset Historis 2 Tahun, & Replay Traffic Generator |
| Adisaputra Zidha Noorizki | 26051905014 | Anggota 2: Archive, Transform (NLP & Validasi DLX), Load (Entity Matching Haversine), & Hasil Akhir |

---

## Ringkasan Dataset Nyata (1 Desember 2024 – 30 November 2026)

| Sumber | Format | Cakupan | Jumlah Rekaman |
| :--- | :--- | :--- | ---: |
| **BMKG (Arsip 2 Tahun)** | JSON (skema arsip) | `darcien/gempa_bumi` (1 Des 2024 – 30 Nov 2026) | 2.084 |
| **BMKG (Feed Langsung)** | JSON (bersarang) | `data.bmkg.go.id/DataMKG/TEWS/gempadirasakan.json` | 15 terakhir |
| **USGS FDSN** | CSV (datar) | Kotak Indonesia (`-11.5..6.5 LS/LU`, `94.5..141.5 BT`, `M >= 2.5`) | 5.073 |
| **GDACS API & RSS** | GeoJSON & XML (RSS) | Peringatan `EQ`, `FL`, `VO`, `TC` wilayah Indonesia | 419 (GeoJSON) / 321 (XML) |

**Atribusi Data:** Seluruh data gempa dan peringatan bencana bersumber dari portal data terbuka resmi **BMKG**, arsip publik **darcien/gempa_bumi** (Sebastian, 2024), layanan **USGS FDSN Event Web Service**, dan **GDACS (Global Disaster Alert and Coordination System)**.

---

## Struktur Repositori

```text
aggregator-gempa-etl/
├── README.md
├── compose.yml                               # Orkestrasi RabbitMQ 3.13, PostgreSQL 16, Scheduler, & 7 Workers
├── Dockerfile                                # Citra Python 3.12 untuk seluruh worker
├── requirements.txt                          # Dependensi Python (pika, psycopg2-binary, APScheduler, dll.)
├── .env.example                              # Template variabel lingkungan
├── .gitignore
├── run_all_notebooks.py                      # Runner otomatis untuk menjalankan Notebook 00–05 berurutan
├── Laporan_Kemajuan_UAS_KBJ_Kelompok_4.pdf   # Dokumen laporan kemajuan proyek
├── db/
│   └── init.sql                              # DDL PostgreSQL 16 (raw_archive, events, event_reports, alerts, view)
├── docs/
│   ├── MESSAGE_CONTRACT.md                   # Kontrak pesan JSON & header AMQP (extracted_at_ms)
│   └── charts/                               # Tabel benchmark.csv dan 5 grafik PNG hasil eksperimen
├── data/
│   └── raw/                                  # Dataset historis 2 tahun nyata (7.576 rekaman + sampel live)
├── notebooks/
│   ├── 00_infrastruktur_dan_kanal.ipynb      # %%writefile rabbitmq.py, scheduler.py, alert_worker.py
│   ├── 01_extract_dan_dataset.ipynb          # %%writefile extract_worker.py, replay.py + inspeksi 5 parser
│   ├── 02_transform.ipynb                    # %%writefile archive_worker.py, transform_worker.py + NLP & DLX
│   ├── 03_load.ipynb                         # %%writefile load_worker.py + entity matching Haversine & lock
│   ├── 04_benchmark.ipynb                    # %%writefile bench.py + 6 skenario benchmark & grafik
│   └── 05_hasil_akhir.ipynb                  # Hasil akhir, 3 assert G5, 50-sampel presisi, & export snapshot
├── scripts/
│   └── export_snapshot.py                    # Sinkronisasi hasil PostgreSQL lokal ke snapshot dashboard Vercel
├── tests/
│   └── test_pipeline.py                      # Unit test + smoke test 7.576 rekaman nyata
├── dashboard/                                # Aplikasi web dashboard React + Vite + Tailwind siap deploy Vercel
└── src/
    ├── __init__.py
    ├── common/
    │   ├── __init__.py
    │   └── rabbitmq.py
    ├── scheduler.py
    ├── extract_worker.py
    ├── replay.py
    ├── archive_worker.py
    ├── transform_worker.py
    ├── load_worker.py
    ├── alert_worker.py
    └── bench.py
```

---

## Cara Menjalankan di Lokal (Windows PowerShell / Linux / macOS + Docker)

1. **Siapkan `.env` (jika belum ada):**
   ```powershell
   Copy-Item .env.example .env
   # Linux/macOS: cp .env.example .env
   ```

2. **Jalankan uji unit (termasuk verifikasi 7.576 rekaman dataset asli):**
   ```powershell
   python -m unittest discover -s tests -v
   ```

3. **Bangun dan nyalakan seluruh kontainer (RabbitMQ, PostgreSQL 16, & 7 Worker):**
   ```powershell
   docker compose up -d --build
   docker compose ps
   ```
   - RabbitMQ Management UI: `http://localhost:15672` (`guest` / `guest`)
   - PostgreSQL 16: `localhost:5432` (`gempa_etl`, `postgres` / `postgrespassword`)

4. **Jalankan Replay Dataset & Penskalaan Horizontal (opsional):**
   ```powershell
   python -m src.replay --mode burst
   docker compose up -d --scale transform-worker=4 --scale load-worker=4
   ```

5. **Jalankan Notebook 00 sampai 05 secara berurutan** (di VS Code Jupyter atau via skrip otomatis):
   ```powershell
   python run_all_notebooks.py
   ```
   Notebook 05 secara otomatis memanggil `scripts/export_snapshot.py` di akhir untuk memperbarui `dashboard/src/data/etl_snapshot.json` menggunakan angka PostgreSQL dan benchmark nyata dari mesin lokal.

6. **Jalankan Dashboard Lokal atau Deploy ke Vercel:**
   ```powershell
   cd dashboard
   npm install
   npm run dev
   ```
   Untuk deploy ke Vercel, atur **Root Directory** pada proyek Vercel ke `dashboard` (`vercel.json` sudah tersedia).



   Penutup

Proyek Sistem Aggregator Data Gempa Bumi (BMKG, USGS, GDACS) — v3.1 Hybrid dikembangkan sebagai implementasi konsep Komputasi Berbasis Jaringan melalui integrasi teknologi Extract, Transform, Load (ETL), message broker RabbitMQ, basis data PostgreSQL, serta pemrosesan data secara terdistribusi. Sistem ini dirancang untuk mengintegrasikan data gempa bumi dan peringatan bencana dari berbagai sumber ke dalam satu pipeline yang terstruktur, terukur, dan dapat dikembangkan lebih lanjut.

Melalui pengujian otomatis, pemrosesan dataset historis, enam skenario benchmark, serta dashboard web interaktif, proyek ini diharapkan dapat menjadi demonstrasi penerapan sistem agregasi data berbasis message-driven architecture yang andal dan skalabel.

Terima kasih telah mengunjungi repositori ini.

Developed by Kelompok 4 — Mahasiswa S2 Informatika, Fakultas Teknik, Universitas Negeri Surabaya.


