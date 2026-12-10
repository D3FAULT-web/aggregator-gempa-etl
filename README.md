# Sistem Aggregator Data Gempa Bumi (BMKG, USGS, GDACS) Berbasis Pipeline ETL & RabbitMQ

Proyek Ujian Akhir Semester (UAS) Mata Kuliah **Komputasi Berbasis Jaringan** — Program Studi S2 Informatika, Fakultas Teknik, Universitas Negeri Surabaya (2026).

## Tim Pengembang (Kelompok 4)
| Nama | NIM | Peran |
| :--- | :--- | :--- |
| Oky Dwi Prasetyo | 26051905034 | Ketua: Arsitektur, Messaging RabbitMQ, Scheduler, Alert Worker, & Benchmark |
| Calycha Irmalia Kurniasari | 26051905016 | Anggota 1: Extract Worker Multiformat & Dataset Historis 2 Tahun |
| Adisaputra Zidha Noorizki | 26051905014 | Anggota 2: Archive, Transform (NLP & Validasi), Load (Entity Matching), & Replay |

---

## Laporan & Dokumentasi Teknis
- **[Laporan Kemajuan Proyek UAS (PDF)](./Laporan_Kemajuan_UAS_KBJ_Kelompok_4.pdf)** — Berisi rancangan sistem, progres implementasi Bab I–V, hasil uji mandiri tahap pertama, serta lampiran kode dan skema basis data.
- **[Kontrak Pesan AMQP (`docs/MESSAGE_CONTRACT.md`)](./docs/MESSAGE_CONTRACT.md)** — Spesifikasi baku header `extracted_at_ms`, *exchange*, *routing key*, dan struktur *payload* JSON lintas kanal (`kb.jobs`, `kb.raw`, `kb.clean`, `kb.dlx`).

---

## Struktur Repositori
```text
aggregator-gempa-etl/
├── Laporan_Kemajuan_UAS_KBJ_Kelompok_4.pdf   # Dokumen laporan kemajuan proyek UAS
├── README.md                                 # Panduan utama dan struktur repositori
├── compose.yml                               # Orkestrasi kontainer RabbitMQ, PostgreSQL, Scheduler, & Workers
├── Dockerfile                                # Citra dasar Python 3.12 untuk seluruh layanan worker
├── requirements.txt                          # Daftar dependensi Python (pika, psycopg2-binary, apscheduler, dll.)
├── db/
│   └── init.sql                              # Skema DDL PostgreSQL 16 (raw_archive, events, event_reports, alerts, & view)
├── docs/
│   └── MESSAGE_CONTRACT.md                   # Kontrak pesan JSON antar-worker
├── notebooks/                                # Jupyter Notebook (.ipynb) untuk unduh dataset 2 tahun, replay, & benchmark
└── src/
    ├── common/
    │   └── rabbitmq.py                       # Modul inti koneksi AMQP, deklarasi topologi, publish, DLX, & consumer
    ├── scheduler.py                          # Penjadwal periodik APScheduler (BMKG 5m, USGS 10m, GDACS 15m)
    └── alert_worker.py                       # Worker penyaring kejadian tingkat tinggi (clean.*.tinggi -> alerts)