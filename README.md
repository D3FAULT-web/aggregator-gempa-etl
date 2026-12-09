# Sistem Aggregator Data Gempa Bumi (BMKG, USGS, GDACS) Berbasis RabbitMQ

Proyek Ujian Akhir Semester Gasal 2026/2027 – Mata Kuliah **Komputasi Berbasis Jaringan**
Program Studi S2 Informatika, Fakultas Teknik, Universitas Negeri Surabaya

## Anggota Kelompok & Pembagian Peran
| Nama | NIM | Peran | Tanggung Jawab |
| :--- | :--- | :--- | :--- |
| **Oky Dwi Prasetyo** | 26051905034 | Ketua – Arsitektur & Messaging | Desain kanal |
| **Calycha Irmalia Kurniasari** | 26051905016 | Anggota 1 – Extract | Reader/parser |
| **Adisaputra Zidha Noorizki** | 26051905014 | Anggota 2 – Transform & Load | Normal |

## Struktur Direktori
- `compose.yml`, `Dockerfile`, `requirements.txt`: Konfigurasi layanan kontainer Doc
- `db/init.sql`: Skema tabel PostgreSQL (`raw_archive`, `events`, `event_reports`, `a
- `src/`: Kode sumber worker ETL, modul kanal pesan `rabbitmq.py`, penjadwal periodi
- `notebooks/`: Eksperimen interaktif `.ipynb` untuk pengunduhan dataset 2 tahun, *r
- `docs/`: Dokumen proposal, laporan kemajuan, laporan akhir (PDF), grafik benchmark

## Cara Menjalankan Sistem
1. Salin `.env.example` menjadi `.env`.
2. Jalankan seluruh layanan kontainer:
