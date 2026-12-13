import { useMemo, useState } from 'react';
import { ArrowRight, Check, Copy } from 'lucide-react';
import type { EtlSnapshot } from '../types/etl';
import { formatUtcTimestamp } from '../utils/seismicUtils';

export type TabKey = 'guide' | 'overview' | 'events' | 'nlp' | 'topology';

interface GuideViewProps {
  snapshot: EtlSnapshot;
  onNavigate: (tab: TabKey, eventId?: number) => void;
}

const fmt = (n: number | undefined) => (n ?? 0).toLocaleString('id-ID');

const SOURCES = [
  {
    name: 'BMKG',
    role: 'Sumber resmi nasional',
    format: 'JSON bersarang',
    access: 'Feed langsung data.bmkg.go.id (15 gempa dirasakan terakhir) + arsip 2 tahun darcien/gempa_bumi',
    text: 'Wilayah dan Dirasakan, bahasa Indonesia',
    key: 'bmkg' as const,
  },
  {
    name: 'USGS',
    role: 'Pembanding seismik independen',
    format: 'CSV datar',
    access: 'FDSN Event Web Service, kotak Indonesia, M ≥ 2,5, diunduh per bulan',
    text: 'place, bahasa Inggris ("123 km SSW of Tobelo")',
    key: 'usgs' as const,
  },
  {
    name: 'GDACS',
    role: 'Informasi dampak (memakai shakemap USGS)',
    format: 'XML RSS ber-namespace + GeoJSON',
    access: 'RSS 7 hari + API geteventlist/SEARCH',
    text: 'Judul peringatan, level Green/Orange/Red, penduduk terpapar',
    key: 'gdacs' as const,
  },
];

const FLOW = [
  { who: 'Scheduler', file: 'src/scheduler.py', what: 'APScheduler menerbitkan job tiap 5 / 10 / 15 menit (BMKG / USGS / GDACS).', via: 'kb.jobs · direct', tab: 'topology' as TabKey },
  { who: 'Extract worker', file: 'src/extract_worker.py', what: 'Satu worker per sumber: ambil HTTP, parse sesuai format, pecah jadi 1 pesan per rekaman.', via: 'kb.raw · topic raw.<sumber>.<format>', tab: 'guide' as TabKey },
  { who: 'Archive worker', file: 'src/archive_worker.py', what: 'Menyimpan salinan mentah setiap pesan ke raw_archive (JSONB) sebagai jejak audit.', via: 'q.archive (raw.#)', tab: 'overview' as TabKey },
  { who: 'Transform worker', file: 'src/transform_worker.py', what: 'Skema 12 field, waktu ke UTC, NLP lokasi dan MMI, validasi, severity. Data rusak ke q.dead dengan alasan.', via: 'kb.clean · topic clean.<jenis>.<tingkat>', tab: 'nlp' as TabKey },
  { who: 'Load worker', file: 'src/load_worker.py', what: 'Entity matching antar-lembaga lalu simpan idempoten ke events dan event_reports.', via: 'q.load (clean.#)', tab: 'events' as TabKey },
  { who: 'Alert worker', file: 'src/alert_worker.py', what: 'Hanya menerima kejadian tingkat tinggi lewat wildcard, dicatat ke tabel alerts.', via: 'q.alert (clean.*.tinggi)', tab: 'overview' as TabKey },
];

const TABLES = [
  { name: 'raw_archive', what: 'Pesan mentah apa adanya (JSONB). Tanpa kunci unik: setiap replay tercatat, karena fungsinya jejak audit.' },
  { name: 'event_reports', what: 'Satu baris per laporan lembaga. Kunci unik (source, source_id) membuat polling atau replay ulang menambah 0 baris.' },
  { name: 'events', what: 'Satu baris per gempa nyata. Laporan beda lembaga digabung bila selisih ≤ 120 detik, ≤ 150 km, dan ≤ 0,8 magnitudo.' },
  { name: 'alerts', what: 'Kejadian tingkat tinggi (M ≥ 6, MMI ≥ VI, tsunami, atau GDACS Orange/Red). Dicatat per laporan.' },
  { name: 'v_daily_earthquake_summary', what: 'View ringkasan harian khusus gempa: jumlah, magnitudo maksimum, dan yang terkonfirmasi lebih dari satu lembaga.' },
];

const STEPS = [
  { title: 'Siapkan perangkat', note: 'Git, Docker Desktop (Engine running), Python 3.12.', cmd: 'git clone https://github.com/D3FAULT-web/aggregator-gempa-etl\ncd aggregator-gempa-etl\nCopy-Item .env.example .env\npip install -r requirements.txt jupyterlab' },
  { title: 'Nyalakan semua layanan', note: '10 kontainer: RabbitMQ, PostgreSQL, scheduler, 3 extract, archive, transform, load, alert.', cmd: 'docker compose up -d --build\ndocker compose ps' },
  { title: 'Buka RabbitMQ UI', note: 'http://localhost:15672, login guest / guest. Tab Exchanges (4) dan Queues (8).', cmd: 'start http://localhost:15672' },
  { title: 'Putar ulang data 2 tahun', note: '7.576 rekaman dikirim ke kb.raw dalam beberapa detik; pantau antrean naik lalu turun.', cmd: 'python -m src.replay --mode burst' },
  { title: 'Cek hasil di database', note: 'Jumlah kejadian, laporan, dan yang lintas lembaga.', cmd: 'docker exec -it kbj_postgres psql -U postgres -d gempa_etl -c "SELECT count(*) FROM events;"' },
  { title: 'Jalankan notebook', note: 'Notebook 00 sampai 05 berisi kode sumber (%%writefile), hasil, dan benchmark.', cmd: 'python run_all_notebooks.py' },
  { title: 'Matikan', note: 'Data tetap tersimpan. Jangan pakai -v kecuali ingin menghapus isi database.', cmd: 'docker compose down' },
];

const DEMO = [
  { min: '1', who: 'Oky', title: 'Masalah', say: 'Satu gempa dilaporkan berbeda oleh BMKG, USGS, dan GDACS: format, bahasa, zona waktu, dan angkanya tidak sama.', show: 'Bagian 3 halaman ini (contoh satu gempa)', tab: 'guide' as TabKey, anchor: 'simpan' },
  { min: '2', who: 'Oky', title: 'Kanal pesan', say: 'Binding, route (direct), dan topic exchange beserta alasan pemilihannya.', show: 'RabbitMQ UI tab Exchanges, lalu halaman Kanal & Benchmark', tab: 'topology' as TabKey },
  { min: '2', who: 'Calycha', title: 'Extract', say: 'Empat format dibaca lewat kode, lalu replay burst: antrean q.transform naik dan turun.', show: 'Bagian 1 halaman ini, terminal replay, RabbitMQ UI tab Queues', tab: 'guide' as TabKey, anchor: 'ambil' },
  { min: '2', who: 'Adisaputra', title: 'Transform', say: 'Teks lokasi dan MMI diurai; data tidak valid ditolak dengan alasan, tidak dibuang diam-diam.', show: 'Halaman NLP & Antrean Mati', tab: 'nlp' as TabKey },
  { min: '2', who: 'Adisaputra', title: 'Load dan ketahanan', say: 'Entity matching, idempotensi, worker dimatikan: 0 data hilang.', show: 'Halaman Kejadian & Pencocokan', tab: 'events' as TabKey },
  { min: '1', who: 'Oky', title: 'Benchmark', say: 'Kapan RabbitMQ lebih unggul dan kapan sekuensial lebih cepat, beserta penyebabnya.', show: 'Halaman Kanal & Benchmark', tab: 'topology' as TabKey },
];

const QA = [
  { q: 'Mana binding, route, dan topic exchange-nya?', a: 'kb.jobs direct (route per sumber), kb.raw dan kb.clean topic dengan binding raw.#, clean.#, clean.*.tinggi.', tab: 'topology' as TabKey },
  { q: 'Apakah ekstraksinya benar-benar berkala?', a: 'Ya, scheduler APScheduler 5/10/15 menit; terlihat di log scheduler dan grafik message rates kb.jobs.', tab: 'topology' as TabKey },
  { q: 'Formatnya apa saja dan bagaimana dibaca?', a: 'JSON bersarang, CSV, XML ber-namespace, GeoJSON; masing-masing punya parser di extract_worker.py.', tab: 'guide' as TabKey },
  { q: 'NLP-nya seperti apa? Kenapa tidak pakai model?', a: 'Berbasis aturan (regex + kamus arah/MMI). Teksnya pendek dan teratur, aturan bisa dijelaskan dan diukur.', tab: 'nlp' as TabKey },
  { q: 'Bagaimana tahu dua laporan itu gempa yang sama?', a: 'Waktu ≤ 120 detik, jarak haversine ≤ 150 km, Δmagnitudo ≤ 0,8, hanya antar-lembaga agar gempa susulan tidak tergabung.', tab: 'events' as TabKey },
  { q: 'Kalau worker atau database mati, datanya hilang?', a: 'Tidak. Ack manual setelah commit; pesan yang belum di-ack kembali ke antrean. Saat database mati, pesan di-requeue, bukan dibuang.', tab: 'events' as TabKey },
  { q: 'Kalau replay dua kali, datanya dobel?', a: 'Tidak. Kunci unik (source, source_id) di event_reports; hanya raw_archive yang bertambah karena jejak audit.', tab: 'events' as TabKey },
  { q: 'Apa manfaat RabbitMQ dibanding sekuensial?', a: 'Lihat 6 skenario benchmark: penskalaan worker, beban tunak, isolasi sumber lambat, dan 0 data hilang saat worker mati.', tab: 'topology' as TabKey },
];

const LIMITS = [
  'Kotak koordinat Indonesia berbentuk persegi: gempa Filipina, Malaysia, dan Timor Leste ikut masuk, sementara beberapa gempa dekat perbatasan (bujur 141,9 dekat Jayapura) tertolak luar_wilayah.',
  'GDACS memakai shakemap USGS, sehingga diposisikan sebagai informasi dampak, bukan pengukuran seismik ketiga.',
  'Nilai lat/lon/magnitudo di tabel events diambil dari laporan yang datang pertama.',
  'Alert dicatat per laporan: satu gempa tinggi dari dua lembaga menghasilkan dua baris alert.',
  'Tingkat kepentingan adalah aturan internal untuk routing, bukan peringatan dini resmi.',
];

function CopyBox({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      window.setTimeout(() => setDone(false), 1500);
    } catch {
      setDone(false);
    }
  };
  return (
    <div className="relative mt-2 rounded-md bg-slate-900 text-slate-100">
      <button
        type="button"
        onClick={copy}
        aria-label="Salin perintah"
        className="absolute right-2 top-2 inline-flex items-center gap-1 rounded bg-white/10 px-2 py-1 text-[11px] hover:bg-white/20"
      >
        {done ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
        {done ? 'Tersalin' : 'Salin'}
      </button>
      <pre className="overflow-x-auto p-3 pr-20 text-xs leading-relaxed"><code>{text}</code></pre>
    </div>
  );
}

function SectionTitle({ id, num, title, lead }: { id: string; num: string; title: string; lead: string }) {
  return (
    <div id={id} className="scroll-mt-20">
      <div className="text-xs font-semibold text-accent">Bagian {num}</div>
      <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{title}</h2>
      <p className="mt-1 max-w-3xl text-sm text-slate-600">{lead}</p>
    </div>
  );
}

export function GuideView({ snapshot, onNavigate }: GuideViewProps) {
  const s = snapshot.summary;
  const trace = useMemo(
    () =>
      snapshot.events.find((e) => e.source_count === 3 && e.severity === 'tinggi') ??
      snapshot.events.find((e) => e.source_count === 3),
    [snapshot.events]
  );

  const seq = snapshot.benchmarks.find((b) => b.scenario_id === 1);
  const scaled = snapshot.benchmarks.filter((b) => b.scenario_id === 2);
  const bestScaled = scaled.reduce<(typeof scaled)[number] | undefined>(
    (best, b) => (!best || b.avg_throughput_msg_s > best.avg_throughput_msg_s ? b : best),
    undefined
  );
  const kill = snapshot.benchmarks.find((b) => b.scenario_id === 5);

  const stages = [
    { label: 'Rekaman mentah 2 tahun', value: s.raw_total, sub: `BMKG ${fmt(s.raw_by_source.bmkg)} · USGS ${fmt(s.raw_by_source.usgs)} · GDACS ${fmt(s.raw_by_source.gdacs)}` },
    { label: 'Ditolak ke q.dead', value: s.dead_count, sub: Object.entries(s.dead_by_reason).map(([k, v]) => `${k} ${fmt(v)}`).join(' · ') },
    { label: 'Laporan tersimpan', value: s.clean_reports_count, sub: 'event_reports, idempoten' },
    { label: 'Kejadian tunggal', value: s.events_count, sub: 'events setelah matching' },
    { label: 'Lintas lembaga', value: s.multi_source_confirmed_count, sub: `2 lembaga ${fmt(s.two_source_count)} · 3 lembaga ${fmt(s.three_source_count)}`, hi: true },
  ];

  const toc = [
    ['ambil', '1. Pengambilan data'],
    ['kerja', '2. Cara sistem bekerja'],
    ['simpan', '3. Penyimpanan'],
    ['replikasi', '4. Replikasi'],
    ['demo', '5. Alur demo'],
    ['tanya', 'Jika dosen bertanya'],
  ];

  return (
    <div className="space-y-12">
      {/* Hero: kesimpulan dulu */}
      <section className="rounded-xl bg-slate-900 p-6 text-white sm:p-8">
        <div className="text-xs font-semibold text-sky-200">UAS Komputasi Berbasis Jaringan · Kelompok 4</div>
        <h1 className="mt-2 max-w-4xl text-3xl font-bold leading-tight sm:text-4xl">
          Satu gempa, tiga lembaga, satu catatan: {fmt(s.raw_total)} laporan mentah menjadi {fmt(s.events_count)} kejadian, {fmt(s.multi_source_confirmed_count)} di antaranya terkonfirmasi lintas lembaga.
        </h1>
        <p className="mt-3 max-w-3xl text-sm text-slate-300">
          Pipeline ETL berjadwal di Python mengambil data gempa BMKG, USGS, dan GDACS (Des 2024 sampai Nov 2026), menyalurkannya lewat RabbitMQ, menyeragamkan teksnya dengan NLP berbasis aturan, lalu menyatukannya di PostgreSQL.
        </p>
        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-5">
          {stages.map((st, i) => (
            <div key={st.label} className={`rounded-lg p-3 ${st.hi ? 'bg-accent text-white' : 'bg-white/10'}`}>
              <div className="text-[11px] text-slate-200">{i + 1}. {st.label}</div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">{fmt(st.value)}</div>
              <div className="mt-1 text-[11px] leading-snug text-slate-300">{st.sub}</div>
            </div>
          ))}
        </div>
        <nav aria-label="Daftar isi panduan" className="mt-6 flex flex-wrap gap-2">
          {toc.map(([id, label]) => (
            <a key={id} href={`#${id}`} className="rounded-full border border-white/25 px-3 py-1.5 text-xs hover:bg-white/10">
              {label}
            </a>
          ))}
        </nav>
      </section>

      {/* 1. Pengambilan data */}
      <section className="space-y-4">
        <SectionTitle id="ambil" num="1" title="Data diambil dari tiga lembaga, dua cara" lead="Cara berkala: scheduler memicu extract worker mengambil data terbaru. Cara historis: pembangkit trafik (src/replay.py) memutar ulang arsip 2 tahun yang tersimpan di data/raw/, dalam mode burst atau laju tetap." />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {SOURCES.map((src) => (
            <div key={src.name} className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-lg font-bold text-slate-900">{src.name}</div>
                <div className="font-mono text-sm tabular-nums text-slate-600">{fmt(s.raw_by_source[src.key])} rekaman</div>
              </div>
              <div className="text-xs text-slate-500">{src.role}</div>
              <dl className="mt-3 space-y-2 text-sm">
                <div><dt className="text-xs text-slate-500">Format</dt><dd className="font-medium text-slate-800">{src.format}</dd></div>
                <div><dt className="text-xs text-slate-500">Akses</dt><dd className="text-slate-700">{src.access}</dd></div>
                <div><dt className="text-xs text-slate-500">Teks untuk NLP</dt><dd className="text-slate-700">{src.text}</dd></div>
              </dl>
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5 text-sm text-slate-700">
          <span className="font-semibold text-slate-900">Jadwal berkala:</span> BMKG tiap 5 menit, USGS tiap 10 menit (query 1 hari terakhir), GDACS tiap 15 menit. Feed GDACS bersifat global, sehingga disaring ke kotak Indonesia (11,5 LS sampai 6,5 LU, 94,5 sampai 141,5 BT) sejak di Extract.
        </div>
      </section>

      {/* 2. Cara bekerja */}
      <section className="space-y-4">
        <SectionTitle id="kerja" num="2" title="Setiap tahap adalah worker terpisah yang hanya bicara lewat RabbitMQ" lead="Karena terpisah, tahap yang lambat atau mati tidak menghentikan tahap lain, dan Transform maupun Load bisa digandakan tanpa mengubah kode. Pesan baru dihapus dari antrean (ack) setelah berhasil disimpan." />
        <ol className="space-y-3">
          {FLOW.map((f, i) => (
            <li key={f.who} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 font-mono text-sm font-semibold text-white">{i + 1}</div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="font-semibold text-slate-900">{f.who} <span className="ml-1 font-mono text-xs font-normal text-slate-500">{f.file}</span></div>
                  <span className="rounded bg-sky-50 px-2 py-0.5 font-mono text-[11px] text-sky-800">{f.via}</span>
                </div>
                <p className="mt-1 text-sm text-slate-700">{f.what}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <span className="font-semibold">Jalur gagal:</span> pesan rusak atau tidak valid dikirim ke <code>kb.dlx</code> (fanout) lalu <code>q.dead</code> beserta alasannya (luar_wilayah, waktu_masa_depan, bukan_gempa, format_rusak). Bila database sedang mati, pesan dikembalikan ke antrean, bukan dibuang.
        </div>
        <button type="button" onClick={() => onNavigate('topology')} className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline">
          Detail topologi 4 exchange dan 8 queue <ArrowRight className="h-4 w-4" />
        </button>
      </section>

      {/* 3. Penyimpanan */}
      <section className="space-y-4">
        <SectionTitle id="simpan" num="3" title="Disimpan bertingkat: mentah, laporan, lalu satu kejadian" lead="PostgreSQL 16 menyimpan empat tabel dan satu view. Advisory lock per jendela 10 menit mencegah dua Load worker membuat kejadian ganda untuk gempa yang sama." />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
          {TABLES.map((t) => (
            <div key={t.name} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="font-mono text-sm font-semibold text-slate-900">{t.name}</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{t.what}</p>
            </div>
          ))}
        </div>
        {trace && (
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-200 p-4">
              <div className="text-xs font-semibold text-accent">Contoh satu gempa dilacak</div>
              <div className="mt-1 text-lg font-bold text-slate-900">
                M {trace.magnitude} · {trace.region}
              </div>
              <div className="text-xs text-slate-500">
                {formatUtcTimestamp(trace.event_time)} · event_id {trace.event_id} · severity {trace.severity} · {trace.source_count} lembaga digabung menjadi 1 baris events
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2">Lembaga</th>
                    <th className="px-4 py-2">source_id</th>
                    <th className="px-4 py-2">Waktu UTC</th>
                    <th className="px-4 py-2 text-right">Lat, Lon</th>
                    <th className="px-4 py-2 text-right">M</th>
                    <th className="px-4 py-2 text-right">Kedalaman</th>
                    <th className="px-4 py-2">Wilayah hasil NLP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {trace.reports.map((r) => (
                    <tr key={r.source + r.source_id}>
                      <td className="px-4 py-2 font-semibold uppercase">{r.source}</td>
                      <td className="px-4 py-2 font-mono">{r.source_id}</td>
                      <td className="px-4 py-2 font-mono">{formatUtcTimestamp(r.event_time)}</td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">{r.lat.toFixed(2)}, {r.lon.toFixed(2)}</td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">{r.magnitude ?? '-'}</td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">{r.depth_km ?? '-'} km</td>
                      <td className="px-4 py-2">{r.region}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 p-4 text-xs text-slate-600">
              <span>Tiga laporan dengan format, bahasa, dan angka berbeda tetap dikenali sebagai satu gempa.</span>
              <button type="button" onClick={() => onNavigate('events', trace.event_id)} className="inline-flex items-center gap-1.5 font-semibold text-accent hover:underline">
                Buka di Kejadian & Pencocokan <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 4. Replikasi */}
      <section className="space-y-4">
        <SectionTitle id="replikasi" num="4" title="Menjalankan ulang di laptop sendiri dalam 7 langkah" lead="Semua layanan berjalan di Docker, jadi RabbitMQ dan PostgreSQL tidak perlu dipasang manual. Dashboard ini menampilkan snapshot hasil eksekusi lokal (scripts/export_snapshot.py), karena Vercel tidak bisa terhubung ke localhost." />
        <ol className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {STEPS.map((st, i) => (
            <li key={st.title} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="font-semibold text-slate-900">{i + 1}. {st.title}</div>
              <p className="mt-0.5 text-xs text-slate-600">{st.note}</p>
              <CopyBox text={st.cmd} />
            </li>
          ))}
        </ol>
      </section>

      {/* 5. Alur demo */}
      <section className="space-y-4">
        <SectionTitle id="demo" num="5" title="Alur demo 10 menit" lead="Layar dibagi dua: RabbitMQ UI di kiri untuk proses yang sedang berjalan, dashboard atau notebook di kanan untuk hasilnya." />
        <ol className="space-y-2">
          {DEMO.map((d, i) => (
            <li key={d.title} className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-4 md:grid-cols-[9rem_minmax(0,1fr)_auto] md:items-center">
              <div>
                <div className="font-mono text-xs text-slate-500 whitespace-nowrap">Langkah {i + 1} · {d.min} mnt</div>
                <div className="text-sm font-semibold text-slate-900">{d.who}</div>
              </div>
              <div>
                <div className="font-semibold text-slate-900">{d.title}</div>
                <p className="text-sm text-slate-700">{d.say}</p>
                <p className="mt-0.5 text-xs text-slate-500">Tunjukkan: {d.show}</p>
              </div>
              <button
                type="button"
                onClick={() => (d.anchor ? document.getElementById(d.anchor)?.scrollIntoView({ behavior: 'smooth' }) : onNavigate(d.tab))}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-slate-300 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                Buka <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ol>
        {(seq || bestScaled || kill) && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {seq && (
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Sekuensial tanpa broker</div>
                <div className="font-mono text-2xl font-semibold tabular-nums">{fmt(seq.avg_throughput_msg_s)} msg/s</div>
              </div>
            )}
            {bestScaled && (
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">RabbitMQ terbaik ({bestScaled.parameter})</div>
                <div className="font-mono text-2xl font-semibold tabular-nums">{fmt(bestScaled.avg_throughput_msg_s)} msg/s</div>
              </div>
            )}
            {kill && (
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-500">Load worker dimatikan paksa</div>
                <div className="font-mono text-2xl font-semibold tabular-nums text-emerald-700">{fmt(kill.lost_messages)} hilang</div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Q&A */}
      <section className="space-y-4">
        <SectionTitle id="tanya" num="6" title="Jika dosen bertanya lebih lanjut" lead="Jawab singkat di sini, lalu buka halaman detailnya." />
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {QA.map((x) => (
            <div key={x.q} className="grid grid-cols-1 gap-2 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] md:items-center">
              <div className="font-semibold text-slate-900">{x.q}</div>
              <div className="text-sm text-slate-700">{x.a}</div>
              <button type="button" onClick={() => onNavigate(x.tab)} className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-accent hover:underline">
                Buka <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
          <div className="text-sm font-semibold text-amber-900">Batasan yang kami akui</div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-900">
            {LIMITS.map((l) => <li key={l}>{l}</li>)}
          </ul>
        </div>
      </section>
    </div>
  );
}
