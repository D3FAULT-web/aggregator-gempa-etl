import { useMemo, type ReactNode } from 'react';
import type { EtlSnapshot, TraceReport } from '../types/etl';
import { formatUtcTimestamp } from '../utils/seismicUtils';

export type TabKey = 'guide' | 'overview' | 'events' | 'nlp' | 'topology';

interface GuideViewProps {
  snapshot: EtlSnapshot;
  onNavigate: (tab: TabKey, eventId?: number) => void;
}

const fmt = (n: number | undefined | null, d = 0) =>
  (n ?? 0).toLocaleString('id-ID', { maximumFractionDigits: d, minimumFractionDigits: d });

const NAME: Record<string, string> = { bmkg: 'BMKG', usgs: 'USGS', gdacs: 'GDACS' };

// Kolom mentah yang benar-benar dibaca Transform; sisanya ditampilkan pudar.
const USED: Record<string, string[]> = {
  bmkg: ['earthquakeAt', 'latitude', 'longitude', 'magnitude', 'depthInKm', 'locationInIndonesian', 'feltOnStations', 'bmkgEarthquakeId'],
  usgs: ['time', 'latitude', 'longitude', 'depth', 'mag', 'id', 'place'],
  gdacs: ['eventtype', 'eventid', 'name', 'htmldescription', 'alertlevel'],
};

const RAW_TEXT: Record<string, string> = { bmkg: 'locationInIndonesian', usgs: 'place', gdacs: 'htmldescription' };

const CLEAN_FIELDS: Array<[string, string]> = [
  ['source_id', 'ID lembaga'],
  ['event_time', 'Waktu UTC'],
  ['lat', 'Lintang'],
  ['lon', 'Bujur'],
  ['depth_km', 'Kedalaman km'],
  ['magnitude', 'Magnitudo'],
  ['region', 'Wilayah (NLP)'],
  ['mmi_max', 'MMI maks'],
  ['tsunami', 'Tsunami'],
  ['event_type', 'Jenis'],
  ['severity', 'Tingkat'],
];

/* ---------- potongan tampilan ---------- */

function Seismogram({ points }: { points: EtlSnapshot['map_points'] }) {
  // map_points urut terbaru dulu; dibalik agar kiri = Des 2024. Tiap ember = magnitudo terbesar.
  const path = useMemo(() => {
    const series = [...points].reverse().map((p) => p[2]);
    const buckets = 420;
    const size = Math.max(1, Math.ceil(series.length / buckets));
    let d = 'M0 40';
    for (let i = 0; i * size < series.length; i++) {
      const m = Math.max(...series.slice(i * size, (i + 1) * size));
      const amp = Math.max(0.6, (m - 2.5) ** 2 * 1.35);
      const x = (i + 0.5) * (1000 / buckets);
      d += ` L${x.toFixed(1)} ${(40 - amp * (i % 2 ? -1 : 1)).toFixed(1)}`;
    }
    return d + ' L1000 40';
  }, [points]);
  return (
    <figure>
      <svg viewBox="0 0 1000 80" preserveAspectRatio="none" className="h-16 w-full text-accent" role="img" aria-label="Magnitudo terbesar per periode, Desember 2024 sampai November 2026">
        <line x1="0" y1="40" x2="1000" y2="40" stroke="white" strokeOpacity="0.15" />
        <path d={path} fill="none" stroke="currentColor" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="mt-1 flex justify-between gap-4 text-[11px] text-slate-400">
        <span>Des 2024</span>
        <span className="text-center">Gelombang ini data asli: magnitudo terbesar tiap ±1,7 hari dari {fmt(points.length)} kejadian</span>
        <span>Nov 2026</span>
      </figcaption>
    </figure>
  );
}

function Step({ id, num, title, lead, children, aside, more }: {
  id: string; num: string; title: string; lead: string; children: ReactNode; aside: ReactNode; more?: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24 rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
      <div className="flex items-center gap-3">
        <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-accent px-2 text-sm font-semibold text-white">{num}</span>
        <span className="text-sm font-medium text-slate-500">{lead}</span>
      </div>
      <h2 className="mt-3 text-2xl font-semibold tracking-tight sm:text-[28px]">{title}</h2>
      <div className="mt-6 grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-3 text-[15px] leading-relaxed text-slate-700">
          {children}
          {more && <div className="pt-1">{more}</div>}
        </div>
        <div className="min-w-0">{aside}</div>
      </div>
    </section>
  );
}

function Panel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50">
      <div className="border-b border-slate-200 px-4 py-2 font-mono text-[11px] text-slate-500">{label}</div>
      <div className="overflow-x-auto p-4">{children}</div>
    </div>
  );
}

function Proof({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl bg-accent-soft px-4 py-3 text-sm text-slate-800">
      <span className="font-semibold text-accent">Bukti saat demo · </span>
      {children}
    </div>
  );
}

function More({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex min-h-10 items-center gap-1 rounded-full border border-slate-300 px-4 text-sm font-medium hover:border-slate-900">
      {children} <span aria-hidden="true">→</span>
    </button>
  );
}

function RawPayload({ r }: { r: TraceReport }) {
  const used = USED[r.source] ?? [];
  return (
    <Panel label={`${NAME[r.source]} · ${r.format.toUpperCase()} · routing key ${r.raw_routing_key}`}>
      <dl className="font-mono text-[12px] leading-[1.7]">
        {Object.entries(r.raw).map(([k, v]) => {
          const on = used.includes(k);
          return (
            <div key={k} className={`grid grid-cols-[10rem_minmax(0,1fr)] gap-3 ${on ? 'text-slate-900' : 'text-slate-400'}`}>
              <dt className="truncate">{k}</dt>
              <dd className="break-words">
                {on ? <mark className="rounded bg-amber-100 px-1 text-slate-900">{String(v)}</mark> : String(v)}
              </dd>
            </div>
          );
        })}
      </dl>
    </Panel>
  );
}

/* ---------- halaman ---------- */

export function GuideView({ snapshot, onNavigate }: GuideViewProps) {
  const s = snapshot.summary;
  const t = snapshot.trace;
  const ev = useMemo(() => (t ? snapshot.events.find((e) => e.event_id === t.event_id) : undefined), [snapshot.events, t]);
  const traceAlerts = useMemo(
    () => (t ? snapshot.alerts.filter((a) => t.reports.some((r) => r.clean.source_id === a.source_id)) : []),
    [snapshot.alerts, t]
  );
  const bmkg = t?.reports.find((r) => r.source === 'bmkg');
  const usgs = t?.reports.find((r) => r.source === 'usgs');

  const bench = snapshot.benchmarks;
  const seq = bench.find((b) => b.scenario_id === 1);
  const burst = bench.filter((b) => b.scenario_id === 2);
  const b1 = burst[0];
  const b8 = burst[burst.length - 1];
  const steady200 = bench.find((b) => b.scenario_id === 3 && b.parameter.includes('200'));
  const kill = bench.find((b) => b.scenario_id === 5);
  const slow = bench.find((b) => b.scenario_id === 6);
  const nlp = snapshot.nlp.stats;

  const funnel: Array<[string, number, string]> = [
    ['Rekaman mentah', s.raw_total, 'BMKG, USGS, GDACS · 2 tahun'],
    ['Ditolak dengan alasan', s.dead_count, 'ke q.dead'],
    ['Laporan tersimpan', s.clean_reports_count, 'event_reports'],
    ['Kejadian unik', s.events_count, 'setelah dicocokkan'],
    ['Dikonfirmasi >1 lembaga', s.multi_source_confirmed_count, `${fmt(s.three_source_count)} oleh ketiganya`],
  ];

  const lessons: Array<[string, string, string]> = [
    [
      'Laporan dari lembaga berbeda tersimpan sebagai kejadian terpisah: satu gempa muncul berkali-kali dan angka "lintas sumber" bernilai 0.',
      'Pencocokan antar-lembaga dengan tiga syarat sekaligus (waktu, jarak, magnitudo) dan kunci per jendela waktu agar dua worker tidak membuat kejadian ganda.',
      `${fmt(s.multi_source_confirmed_count)} kejadian terkonfirmasi lebih dari satu lembaga.`,
    ],
    [
      'Grafik menunjukkan multi-worker lebih lambat dari sekuensial, tanpa penjelasan.',
      'Beban yang sama (7.576 pesan), 3 kali ulang, dilaporkan apa adanya termasuk target yang tidak tercapai.',
      seq && b1 && b8
        ? `Sekuensial ${fmt(seq.avg_throughput_msg_s, 1)} pesan/dtk; RabbitMQ ${fmt(b1.avg_throughput_msg_s, 1)} (1 pasang) sampai ${fmt(b8.avg_throughput_msg_s, 1)} (8 pasang). Target 200/dtk hanya tercapai ${fmt(steady200?.avg_throughput_msg_s, 1)}.`
        : 'Lihat Kanal & benchmark.',
    ],
    [
      'Dashboard publik punya tombol "reset DB" dan "kosongkan antrean".',
      'Dashboard hanya membaca snapshot. Operasi yang menghapus data hanya dari notebook.',
      'Tidak ada tombol yang bisa mengubah data dari internet.',
    ],
    [
      'Saat database mati, pesan dianggap rusak dan dibuang.',
      'Gangguan database dibedakan dari data rusak: pesan dikembalikan ke antrean.',
      `Diuji dengan mematikan PostgreSQL saat replay; worker dimatikan paksa: ${fmt(kill?.lost_messages)} pesan hilang.`,
    ],
    [
      'Pengurai teks lokasi gagal diam-diam pada variasi penulisan nyata.',
      'Pola NLP diuji ke seluruh data asli, yang gagal diperbaiki dan diberi unit test.',
      `${fmt(nlp.bmkg_wilayah_parsed)} dari ${fmt(nlp.bmkg_total)} teks Wilayah BMKG terurai.`,
    ],
  ];

  const faq: Array<[string, ReactNode, TabKey?]> = [
    ['Mana binding, route, dan topic exchange-nya?', <>kb.jobs bertipe direct (route per lembaga). kb.raw dan kb.clean bertipe topic dengan binding <code>raw.#</code>, <code>clean.#</code>, dan <code>clean.*.tinggi</code>. kb.dlx bertipe fanout ke q.dead. Lihat bagian 02.</>, 'topology'],
    ['Apakah pengambilannya benar-benar berkala?', <>Ya. APScheduler mengirim job tiap 5, 10, dan 15 menit. Terlihat di <code>docker compose logs scheduler</code> dan grafik message rate kb.jobs di RabbitMQ UI.</>],
    ['Format data apa saja yang dibaca?', <>JSON bersarang (BMKG), CSV (USGS), XML RSS ber-namespace dan GeoJSON (GDACS). Masing-masing punya parser di <code>src/extract_worker.py</code>.</>],
    ['NLP-nya seperti apa? Kenapa tidak pakai model?', <>Berbasis aturan: pola teks dan kamus arah serta skala MMI. Teks lembaga pendek dan teratur, jadi aturan bisa dijelaskan dan diukur: {fmt(nlp.bmkg_wilayah_parsed)}/{fmt(nlp.bmkg_total)} Wilayah BMKG dan {fmt(nlp.usgs_place_parsed)}/{fmt(nlp.usgs_total)} place USGS terurai.</>, 'nlp'],
    ['Bagaimana tahu dua laporan itu gempa yang sama?', <>Selisih waktu ≤ 120 detik, jarak ≤ 150 km, selisih magnitudo ≤ 0,8, dan harus dari lembaga berbeda. Bila ada beberapa kandidat, dipilih skor selisih terkecil. Lihat bagian 04.</>, 'events'],
    ['Kalau worker atau database mati, datanya hilang?', <>Tidak. Pesan baru di-ack setelah tersimpan, jadi pesan worker yang mati kembali ke antrean. Saat database mati, pesan dikembalikan ke antrean, bukan dibuang. Benchmark skenario 5: {fmt(kill?.lost_messages)} pesan hilang.</>, 'topology'],
    ['Kalau replay dijalankan dua kali, datanya dobel?', <>Tidak. Kunci unik (source, source_id) di event_reports. Hanya raw_archive yang bertambah karena memang jejak audit.</>],
    ['Apa untungnya RabbitMQ dibanding sekuensial?', <>Bisa diskalakan ({seq && b8 ? `${fmt(seq.avg_throughput_msg_s, 1)} → ${fmt(b8.avg_throughput_msg_s, 1)} pesan/dtk` : 'lihat benchmark'}), lembaga yang lambat tidak menahan yang lain, dan tahan worker mati. Harganya: latensi per pesan lebih tinggi saat antrean menumpuk.</>, 'topology'],
    ['Apa keterbatasan sistem ini?', <>Kotak koordinat Indonesia berbentuk persegi, jadi gempa Filipina dan Timor Leste ikut masuk. GDACS memakai shakemap USGS, jadi bukan pengukuran independen ketiga. Nilai di tabel events diambil dari laporan pertama. Tingkat kepentingan adalah aturan internal, bukan peringatan dini resmi.</>],
  ];

  const steps: Array<[string, string]> = [
    ['Salin repo dan siapkan konfigurasi', 'git clone https://github.com/D3FAULT-web/aggregator-gempa-etl\ncd aggregator-gempa-etl\nCopy-Item .env.example .env'],
    ['Nyalakan 10 kontainer (perlu Docker Desktop)', 'docker compose up -d --build'],
    ['Pasang pustaka Python (3.12)', 'pip install -r requirements.txt jupyterlab'],
    ['Putar ulang data 2 tahun', 'python -m src.replay --mode burst'],
    ['Cek database; antrean di localhost:15672 (guest/guest)', 'docker exec -it kbj_postgres psql -U postgres -d gempa_etl -c "SELECT count(*) FROM events;"'],
    ['Jalankan semua notebook', 'python run_all_notebooks.py'],
  ];

  const demo: Array<[string, string, string, string]> = [
    ['0:00', 'Oky', 'Masalah: satu gempa, tiga catatan berbeda', 'Halaman ini, bagian 01'],
    ['1:00', 'Oky', 'Kanal pesan: route, binding, topic', 'RabbitMQ UI, Exchanges · bagian 02'],
    ['3:00', 'Calycha', 'Extract dan replay burst: antrean naik lalu turun', 'Terminal + RabbitMQ UI, Queues'],
    ['5:00', 'Adisaputra', 'Transform, NLP, dan data yang ditolak', 'Bagian 03 · NLP & data ditolak'],
    ['7:00', 'Adisaputra', 'Pencocokan, idempotensi, worker dimatikan', 'Bagian 04–05 · Kejadian'],
    ['9:00', 'Oky', 'Benchmark: kapan RabbitMQ unggul, kapan tidak', 'Kanal & benchmark'],
  ];

  return (
    <article className="space-y-6">
      {/* Pembuka */}
      <header className="overflow-hidden rounded-3xl bg-slate-900 p-6 text-white sm:p-10">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs text-slate-200">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" /> UAS Komputasi Berbasis Jaringan · Kelompok 4
        </div>
        <h1 className="mt-5 max-w-4xl text-[34px] font-semibold leading-[1.1] tracking-tight sm:text-5xl">
          Tiga lembaga mencatat gempa yang sama dengan cara berbeda. <span className="text-accent">Lindu menyatukannya.</span>
        </h1>
        <p className="mt-5 max-w-2xl text-[16px] leading-relaxed text-slate-300">
          BMKG menulis dalam bahasa Indonesia dan JSON, USGS dalam bahasa Inggris dan CSV, GDACS dalam XML dengan level peringatan. Waktu,
          koordinat, bahkan magnitudonya sering berbeda. Lindu mengambil ketiganya secara berkala, mengalirkannya lewat RabbitMQ,
          menyeragamkan teksnya, lalu memutuskan laporan mana yang sebenarnya gempa yang sama.
        </p>

        <ol className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-white/10 md:grid-cols-5">
          {funnel.map(([label, value, sub], i) => (
            <li key={label} className={`p-4 ${i === funnel.length - 1 ? 'bg-accent' : 'bg-slate-900'}`}>
              <div className="text-xs text-slate-300">{label}</div>
              <div className="mt-1 font-mono text-2xl font-medium tabular-nums sm:text-[28px]">{fmt(value)}</div>
              <div className="mt-0.5 text-xs text-slate-300/80">{sub}</div>
            </li>
          ))}
        </ol>

        <div className="mt-8">
          <Seismogram points={snapshot.map_points} />
        </div>
      </header>

      {/* Navigasi bagian */}
      <nav aria-label="Bagian halaman" className="sticky top-[68px] z-30 -mx-1 flex gap-1 overflow-x-auto rounded-full border border-slate-200 bg-white/90 p-1 backdrop-blur md:top-[60px]">
        {[
          ['ambil', '01 Diambil'], ['antre', '02 Diantrekan'], ['seragam', '03 Diseragamkan'], ['cocok', '04 Dicocokkan'],
          ['simpan', '05 Disimpan'], ['pelajaran', 'Pembeda'], ['faq', 'FAQ'], ['jalankan', 'Replikasi'], ['demo', 'Alur demo'],
        ].map(([id, label]) => (
          <a key={id} href={`#${id}`} className="whitespace-nowrap rounded-full px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900">
            {label}
          </a>
        ))}
      </nav>

      {t && ev && (
        <div className="flex flex-col gap-1 rounded-2xl border border-accent/30 bg-accent-soft px-5 py-4 sm:flex-row sm:items-center sm:gap-3">
          <span className="text-sm font-medium text-accent">Kita ikuti satu gempa dari awal sampai akhir</span>
          <span className="text-[17px] font-semibold">
            M{fmt(ev.magnitude, 1)} · {ev.region} · {formatUtcTimestamp(ev.event_time).slice(0, 16)} UTC
          </span>
        </div>
      )}

      {/* 01 */}
      <Step
        id="ambil" num="01" lead="Extract" title="Diambil dari tiga lembaga"
        aside={t ? <div className="space-y-3">{t.reports.map((r) => <RawPayload key={r.source} r={r} />)}</div> : null}
      >
        <p>
          Scheduler (<code>src/scheduler.py</code>) mengirim tugas ke antrean tiap <b>5 menit untuk BMKG, 10 menit untuk USGS, 15 menit untuk GDACS</b>.
          Satu extract worker per lembaga mengambil data lewat HTTP, membaca formatnya, lalu memecahnya menjadi satu pesan per gempa.
        </p>
        <p>
          Data dua tahun ke belakang tidak bisa ditarik ulang dari feed harian, jadi diunduh sekali ke <code>data/raw/</code> lalu diputar ulang oleh{' '}
          <code>src/replay.py</code> ke jalur yang sama, cepat sekaligus (burst) atau pada laju tetap.
        </p>
        <p>
          Di samping adalah payload asli gempa ini; kolom yang disorot adalah yang dibaca sistem. BMKG mencatat <b>M{String(bmkg?.raw.magnitude ?? '-')}</b> dan
          menyebut Sangihe; USGS mencatat <b>M{String(usgs?.raw.mag ?? '-')}</b> dan menyebut Filipina.
        </p>
        <Proof>jalankan <code>python -m src.replay --mode burst</code>, lalu buka RabbitMQ UI tab Queues: q.transform dan q.archive naik ribuan lalu turun ke nol.</Proof>
      </Step>

      {/* 02 */}
      <Step
        id="antre" num="02" lead="RabbitMQ" title="Diantrekan lewat empat exchange"
        more={<More onClick={() => onNavigate('topology')}>Topologi 4 exchange dan 8 queue</More>}
        aside={
          <Panel label="jalur pesan gempa ini">
            <ol className="space-y-2.5 text-[13px]">
              {[
                ['Job', 'kb.jobs', 'direct', 'key bmkg / usgs / gdacs', 'q.extract.<lembaga>'],
                ...(t?.reports ?? []).map((r) => ['Mentah', 'kb.raw', 'topic', `key ${r.raw_routing_key}`, 'q.transform + q.archive (raw.#)']),
                ['Bersih', 'kb.clean', 'topic', `key ${t?.reports[0].clean_routing_key ?? 'clean.gempa.tinggi'}`, 'q.load (clean.#) + q.alert (clean.*.tinggi)'],
                ['Ditolak', 'kb.dlx', 'fanout', 'tanpa key', 'q.dead (tidak dilalui gempa ini)'],
              ].map(([stage, ex, type, key, q], i) => (
                <li key={i} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 rounded-xl bg-white p-3">
                  <span className="text-xs font-medium text-slate-500">{stage}</span>
                  <span className="min-w-0">
                    <span className="font-mono font-medium">{ex}</span> <span className="rounded bg-slate-100 px-1.5 text-xs text-slate-600">{type}</span>
                    <span className="block font-mono text-xs text-slate-500">{key} → {q}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Panel>
        }
      >
        <p>
          Setiap tahap adalah program terpisah yang hanya bertukar pesan. Kalau Transform lambat, pesan menunggu di antrean, bukan hilang. Kalau beban
          naik, Transform dan Load bisa digandakan tanpa mengubah kode.
        </p>
        <p>
          <b>Route</b>: kb.jobs bertipe direct, jadi job BMKG hanya sampai ke worker BMKG. <b>Binding</b> dan <b>topic</b>: pola <code>raw.#</code> membuat
          satu pesan mentah diterima dua antrean sekaligus (diolah dan diarsip); pola <code>clean.*.tinggi</code> membuat antrean alert hanya menerima
          kejadian tingkat tinggi tanpa filter di kode.
        </p>
        <p>Pesan baru dihapus dari antrean (ack) setelah tersimpan. Worker yang mati di tengah jalan membuat pesannya kembali ke antrean.</p>
        <Proof>RabbitMQ UI → Exchanges → kb.clean → Bindings: clean.# ke q.load dan clean.*.tinggi ke q.alert.</Proof>
      </Step>

      {/* 03 */}
      <Step
        id="seragam" num="03" lead="Transform + NLP" title="Diseragamkan menjadi 12 field yang sama"
        more={<More onClick={() => onNavigate('nlp')}>Statistik NLP dan data yang ditolak</More>}
        aside={
          t ? (
            <div className="space-y-3">
              <Panel label="teks bebas → struktur">
                <div className="space-y-3 text-[13.5px]">
                  {t.reports.map((r) => (
                    <div key={r.source} className="rounded-xl bg-white p-3">
                      <div className="text-xs font-semibold text-slate-500">{NAME[r.source]}</div>
                      <div className="mt-1 font-mono text-[12px] text-slate-500">“{String(r.raw[RAW_TEXT[r.source]] ?? '')}”</div>
                      <div className="mt-1 font-medium">→ {r.clean.region}</div>
                    </div>
                  ))}
                  {bmkg?.raw.feltOnStations && (
                    <div className="rounded-xl bg-white p-3">
                      <div className="text-xs font-semibold text-slate-500">BMKG · Dirasakan</div>
                      <div className="mt-1 font-mono text-[12px] text-slate-500">“{String(bmkg.raw.feltOnStations)}”</div>
                      <div className="mt-1 font-medium">→ MMI maksimum {bmkg.clean.mmi_max}</div>
                    </div>
                  )}
                </div>
              </Panel>
              <Panel label="hasil Transform">
                <table className="w-full text-left text-[12.5px]">
                  <thead>
                    <tr className="text-slate-500">
                      <th className="py-1.5 pr-3 font-normal" />
                      {t.reports.map((r) => <th key={r.source} className="py-1.5 pr-3 font-semibold text-slate-900">{NAME[r.source]}</th>)}
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {CLEAN_FIELDS.map(([k, label]) => {
                      const vals = t.reports.map((r) => (r.clean as unknown as Record<string, unknown>)[k]);
                      const differs = new Set(vals.map(String)).size > 1 && !['source_id', 'region'].includes(k);
                      return (
                        <tr key={k} className="border-t border-slate-200 align-top">
                          <td className="py-1.5 pr-3 font-sans text-slate-500">{label}</td>
                          {vals.map((v, i) => (
                            <td key={i} className={`py-1.5 pr-3 ${differs ? 'text-accent' : ''}`}>
                              {v === null || v === undefined ? '-' : String(v).replace('T', ' ').replace('Z', '')}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="mt-2 text-xs text-slate-500">Warna oranye: nilai yang berbeda antar-lembaga.</p>
              </Panel>
            </div>
          ) : null
        }
      >
        <p>
          Transform (<code>src/transform_worker.py</code>) mengubah semua laporan ke skema yang sama: waktu ke UTC, angka teks ke angka, dan teks lokasi
          bebas menjadi jarak, arah, dan nama tempat. Arah bahasa Inggris (SW, NNE) diterjemahkan; singkatan Kab. dan Kep. dipanjangkan.
        </p>
        <p>
          NLP-nya berbasis aturan (pola teks dan kamus), bukan model, sehingga bisa dijelaskan dan diukur: <b>{fmt(nlp.bmkg_wilayah_parsed)}/{fmt(nlp.bmkg_total)}</b> teks
          Wilayah BMKG dan <b>{fmt(nlp.usgs_place_parsed)}/{fmt(nlp.usgs_total)}</b> teks USGS terurai.
        </p>
        <p>
          Tingkat dihitung di sini: <b>tinggi</b> bila M ≥ 6, MMI ≥ VI, ada tsunami, atau GDACS Orange/Red, lalu masuk ke routing key. Data di luar
          Indonesia, dari masa depan, atau bukan gempa dikirim ke q.dead beserta alasannya ({fmt(s.dead_count)} rekaman).
        </p>
        <Proof><code>docker compose logs transform-worker</code>, atau Notebook 02 yang menghitung keberhasilan NLP per lembaga.</Proof>
      </Step>

      {/* 04 */}
      <Step
        id="cocok" num="04" lead="Load · entity matching" title="Dicocokkan: laporan mana yang gempa yang sama"
        more={ev && <More onClick={() => onNavigate('events', ev.event_id)}>Buka gempa ini di Kejadian</More>}
        aside={
          t ? (
            <Panel label="perbandingan antar-lembaga untuk gempa ini">
              <table className="w-full text-right text-[13px]">
                <thead className="text-xs text-slate-500">
                  <tr>
                    <th className="py-1.5 text-left font-normal">Pasangan</th>
                    <th className="py-1.5 font-normal">Δ waktu</th>
                    <th className="py-1.5 font-normal">Jarak</th>
                    <th className="py-1.5 font-normal">Δ M</th>
                    <th className="py-1.5 font-normal">Skor</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {t.pairs.map((p) => (
                    <tr key={p.pair} className="border-t border-slate-200">
                      <td className="py-2 text-left font-sans font-medium">{p.pair}</td>
                      <td>{fmt(p.dt_sec)} dtk</td>
                      <td>{fmt(p.dist_km, 1)} km</td>
                      <td>{fmt(p.dmag, 1)}</td>
                      <td>{fmt(p.score, 3)}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-slate-300 text-slate-500">
                    <td className="py-2 text-left font-sans">Batas</td>
                    <td>≤ 120</td>
                    <td>≤ 150</td>
                    <td>≤ 0,8</td>
                    <td>kecil = mirip</td>
                  </tr>
                </tbody>
              </table>
              <div className="mt-4 flex items-center gap-3 rounded-xl bg-white p-3 text-[14px]">
                <span className="font-mono text-2xl font-medium">{t.reports.length} → 1</span>
                <span>Semua pasangan lolos tiga batas, jadi laporannya disimpan sebagai satu kejadian (event_id {t.event_id}).</span>
              </div>
            </Panel>
          ) : null
        }
      >
        <p>
          Load (<code>src/load_worker.py</code>) mencari kejadian dari lembaga lain dengan <b>selisih waktu ≤ 120 detik, jarak ≤ 150 km, dan selisih
          magnitudo ≤ 0,8</b>. Ketiganya harus terpenuhi. Bila ada beberapa kandidat, dipilih skor terkecil: Δwaktu/120 + jarak/150 + ΔM/0,8.
        </p>
        <p>
          Laporan dari lembaga yang sama tidak pernah digabung, agar gempa susulan tetap tercatat terpisah. Dua Load worker yang berjalan bersamaan
          dicegah membuat kejadian ganda dengan kunci (advisory lock) per jendela 10 menit.
        </p>
        <Proof><code>SELECT event_id, count(*) FROM event_reports GROUP BY 1 HAVING count(*) &gt; 1;</code></Proof>
      </Step>

      {/* 05 */}
      <Step
        id="simpan" num="05" lead="PostgreSQL" title="Disimpan bertingkat, tanpa data dobel"
        more={<More onClick={() => onNavigate('overview')}>Peta seluruh kejadian</More>}
        aside={
          t && ev ? (
            <Panel label="baris yang dihasilkan gempa ini">
              <div className="space-y-2.5 text-[13px]">
                {[
                  ['raw_archive', `${t.reports.length} baris JSONB`, ['payload mentah seperti di bagian 01']],
                  ['event_reports', `${t.reports.length} baris · unik (source, source_id)`, t.reports.map((r) => `${r.source} ${r.clean.source_id} → event_id ${t.event_id}`)],
                  ['events', '1 baris', [`event_id ${ev.event_id} · M${ev.magnitude} · ${ev.depth_km} km · ${ev.severity} · ${ev.source_count} lembaga`]],
                  ['alerts', `${traceAlerts.length} baris · satu per laporan tinggi`, traceAlerts.map((a) => `alert_id ${a.alert_id} · ${a.source} · M${a.magnitude}`)],
                ].map(([table, note, rows]) => (
                  <div key={table as string} className="rounded-xl bg-white p-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-mono font-medium">{table as string}</span>
                      <span className="text-xs text-slate-500">{note as string}</span>
                    </div>
                    {(rows as string[]).map((row) => <div key={row} className="mt-1 font-mono text-[12px] text-slate-600">{row}</div>)}
                  </div>
                ))}
              </div>
            </Panel>
          ) : null
        }
      >
        <p>
          <b>raw_archive</b> menyimpan pesan mentah sebagai jejak audit (sengaja tanpa kunci unik). <b>event_reports</b> menyimpan satu baris per laporan
          lembaga. <b>events</b> satu baris per gempa nyata. <b>alerts</b> diisi worker terpisah dari antrean q.alert.
        </p>
        <p>
          Polling atau replay berulang tidak membuat data dobel karena kunci unik (source, source_id). View <code>v_daily_earthquake_summary</code> merangkum
          gempa per hari.
        </p>
        <p className="text-sm text-slate-500">
          Catatan jujur: magnitudo dan kedalaman di tabel events diambil dari laporan yang datang pertama. Nilai asli setiap lembaga tetap ada di event_reports.
        </p>
        <Proof>jalankan replay dua kali: jumlah event_reports tidak berubah, hanya raw_archive yang bertambah.</Proof>
      </Step>

      {/* Pembeda */}
      <section id="pelajaran" className="scroll-mt-24 rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="text-sm font-medium text-accent">Pembeda</div>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight sm:text-[28px]">Pelajaran dari sistem sejenis</h2>
        <p className="mt-2 max-w-2xl text-slate-600">
          Sebelum membangun, kami mempelajari kesalahan yang sering muncul di pipeline gempa serupa. Setiap baris punya bukti dari data kami sendiri.
        </p>
        <div className="mt-6 grid grid-cols-1 gap-3">
          {lessons.map(([bad, ours, proof]) => (
            <div key={bad} className="grid grid-cols-1 gap-3 rounded-2xl bg-slate-50 p-4 md:grid-cols-3 md:gap-6">
              <div>
                <div className="text-xs font-medium text-slate-400">Yang sering terjadi</div>
                <div className="mt-1 text-[14px] text-slate-600">{bad}</div>
              </div>
              <div>
                <div className="text-xs font-medium text-slate-400">Keputusan kami</div>
                <div className="mt-1 text-[14px]">{ours}</div>
              </div>
              <div>
                <div className="text-xs font-medium text-accent">Bukti</div>
                <div className="mt-1 text-[14px] font-semibold">{proof}</div>
              </div>
            </div>
          ))}
        </div>
        {slow && (
          <p className="mt-4 text-sm text-slate-600">
            Dari benchmark juga: saat BMKG sengaja diperlambat 5 detik, 200 pesan lembaga lain tetap selesai dalam {fmt(slow.avg_duration_s, 2)} detik karena
            tiap lembaga punya antrean sendiri.
          </p>
        )}
      </section>

      {/* FAQ */}
      <section id="faq" className="scroll-mt-24 rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="text-sm font-medium text-accent">FAQ</div>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight sm:text-[28px]">Pertanyaan yang sering muncul</h2>
        <div className="mt-6 divide-y divide-slate-200 border-y border-slate-200">
          {faq.map(([q, a, tab]) => (
            <details key={q} className="group py-1">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium">
                {q}
                <span className="text-xl text-slate-400 transition-transform group-open:rotate-45" aria-hidden="true">+</span>
              </summary>
              <div className="pb-4 pr-8 text-[15px] leading-relaxed text-slate-600">
                {a}
                {tab && (
                  <div className="mt-3">
                    <More onClick={() => onNavigate(tab)}>Lihat detail</More>
                  </div>
                )}
              </div>
            </details>
          ))}
        </div>
      </section>

      {/* Replikasi + Demo */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section id="jalankan" className="scroll-mt-24 rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="text-sm font-medium text-accent">Replikasi</div>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight">Menjalankan di laptop sendiri</h2>
          <p className="mt-2 text-slate-600">
            Semua layanan berjalan di Docker. Halaman ini tidak terhubung ke server: Vercel tidak bisa menjangkau localhost, jadi yang tampil adalah
            snapshot hasil eksekusi lokal (<code>scripts/export_snapshot.py</code>).
          </p>
          <ol className="mt-5 space-y-4">
            {steps.map(([title, cmd], i) => (
              <li key={title} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold">{i + 1}</span>
                <div className="min-w-0">
                  <div className="text-[14px] font-medium">{title}</div>
                  <pre className="mt-1.5 overflow-x-auto rounded-xl bg-slate-900 px-3.5 py-2.5 text-[12px] leading-5 text-slate-100"><code>{cmd}</code></pre>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-sm text-slate-500">Mematikan: <code>docker compose down</code>. Jangan tambahkan <code>-v</code> kecuali ingin menghapus isi database.</p>
        </section>

        <section id="demo" className="scroll-mt-24 rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="text-sm font-medium text-accent">Presentasi</div>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight">Alur demo 10 menit</h2>
          <p className="mt-2 text-slate-600">
            RabbitMQ UI di kiri layar untuk proses yang sedang berjalan, halaman ini di kanan untuk penjelasan. Pertanyaan lanjutan dijawab dari FAQ atau halaman detail.
          </p>
          <ol className="relative mt-5 space-y-5 border-l border-slate-200 pl-5">
            {demo.map(([time, who, what, where]) => (
              <li key={time} className="relative">
                <span className="absolute -left-[26px] top-1.5 h-2.5 w-2.5 rounded-full bg-accent ring-4 ring-white" />
                <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="font-mono text-slate-500">{time}</span>
                  <span className="font-semibold">{who}</span>
                </div>
                <div className="text-[15px]">{what}</div>
                <div className="text-sm text-slate-500">{where}</div>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </article>
  );
}
