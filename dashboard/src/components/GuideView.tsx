import { useMemo, type ReactNode } from 'react';
import type { EtlSnapshot, TraceReport } from '../types/etl';
import { formatUtcTimestamp } from '../utils/seismicUtils';

export type TabKey = 'guide' | 'overview' | 'events' | 'nlp' | 'topology';

export const GUIDE_SECTIONS: Array<[string, string]> = [
  ['masalah', '1. Masalah'],
  ['input', '2. Input data'],
  ['proses', '3. Proses ETL'],
  ['output', '4. Output'],
  ['snapshot', 'Tentang snapshot'],
  ['faq', 'FAQ'],
  ['replikasi', 'Menjalankan ulang'],
];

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
    <section id={id} className="scroll-mt-6 rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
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
      <span className="font-semibold text-accent">Cara memverifikasi · </span>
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

function SectionHead({ id, num, title, lead }: { id: string; num: string; title: string; lead: string }) {
  return (
    <div id={id} className="scroll-mt-6 px-1 pt-8">
      <div className="text-sm font-semibold text-accent">{num}</div>
      <h2 className="mt-1 text-3xl font-semibold tracking-tight sm:text-[34px]">{title}</h2>
      <p className="mt-2 max-w-3xl text-[16px] leading-relaxed text-slate-600">{lead}</p>
    </div>
  );
}

function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 ${className}`}>{children}</div>;
}

function Stat({ label, value, sub, hi }: { label: string; value: string; sub?: string; hi?: boolean }) {
  return (
    <div className={`rounded-2xl p-5 ${hi ? 'bg-accent text-white' : 'border border-slate-200 bg-white'}`}>
      <div className={`text-sm ${hi ? 'text-white/85' : 'text-slate-500'}`}>{label}</div>
      <div className="mt-1 font-mono text-3xl font-medium tabular-nums">{value}</div>
      {sub && <div className={`mt-1 text-[13px] ${hi ? 'text-white/85' : 'text-slate-500'}`}>{sub}</div>}
    </div>
  );
}

const SOURCES = [
  {
    key: 'bmkg', name: 'BMKG', role: 'Lembaga resmi nasional',
    where: 'data.bmkg.go.id (feed 15 gempa dirasakan terakhir); arsip 2 tahun dari repositori publik darcien/gempa_bumi',
    every: 'tiap 5 menit', format: 'JSON bersarang', lang: 'Indonesia',
    kinds: 'waktu, koordinat, magnitudo, kedalaman, teks Wilayah, teks Dirasakan (skala MMI Romawi)',
  },
  {
    key: 'usgs', name: 'USGS', role: 'Jaringan seismik internasional',
    where: 'FDSN Event Web Service, dibatasi kotak Indonesia dan M ≥ 2,5; arsip diunduh per bulan',
    every: 'tiap 10 menit', format: 'CSV datar', lang: 'Inggris',
    kinds: 'waktu (milidetik), koordinat, magnitudo, kedalaman, teks place ("44 km SW of ...")',
  },
  {
    key: 'gdacs', name: 'GDACS', role: 'Sistem peringatan bencana global',
    where: 'RSS 7 hari terakhir dan API geteventlist; feed global disaring ke kotak Indonesia',
    every: 'tiap 15 menit', format: 'XML ber-namespace, GeoJSON', lang: 'Inggris',
    kinds: 'waktu, koordinat, magnitudo, level peringatan Green/Orange/Red, jenis bencana, populasi terdampak',
  },
] as const;

export function GuideView({ snapshot, onNavigate }: GuideViewProps) {
  const s = snapshot.summary;
  const t = snapshot.trace;
  const ev = useMemo(() => (t ? snapshot.events.find((e) => e.event_id === t.event_id) : undefined), [snapshot.events, t]);
  const traceAlerts = useMemo(
    () => (t ? snapshot.alerts.filter((a) => t.reports.some((r) => r.clean.source_id === a.source_id)) : []),
    [snapshot.alerts, t]
  );
  const bmkg = t?.reports.find((r) => r.source === 'bmkg');

  const bench = snapshot.benchmarks;
  const seq = bench.find((b) => b.scenario_id === 1);
  const burst = bench.filter((b) => b.scenario_id === 2);
  const b1 = burst[0];
  const b8 = burst[burst.length - 1];
  const steady200 = bench.find((b) => b.scenario_id === 3 && b.parameter.includes('200'));
  const kill = bench.find((b) => b.scenario_id === 5);
  const slow = bench.find((b) => b.scenario_id === 6);
  const nlp = snapshot.nlp.stats;
  const pct = (a: number, b: number) => (b ? `${fmt((100 * a) / b, 1)}%` : '-');

  const funnel: Array<[string, number, string]> = [
    ['Rekaman mentah', s.raw_total, 'BMKG, USGS, GDACS · 2 tahun'],
    ['Ditolak dengan alasan', s.dead_count, 'ke q.dead'],
    ['Laporan tersimpan', s.clean_reports_count, 'event_reports'],
    ['Kejadian unik', s.events_count, 'setelah dicocokkan'],
    ['Dikonfirmasi >1 lembaga', s.multi_source_confirmed_count, `${fmt(s.three_source_count)} oleh ketiganya`],
  ];

  const quality: Array<[string, string]> = [
    ['Satu gempa tidak tercatat berkali-kali', `Laporan dari lembaga berbeda digabung bila waktu, jarak, dan magnitudonya cocok: ${fmt(s.multi_source_confirmed_count)} kejadian terkonfirmasi lebih dari satu lembaga.`],
    ['Tidak ada data dobel', 'Replay ulang seluruh data menambah 0 laporan baru, karena setiap laporan dikunci oleh (lembaga, ID lembaga).'],
    ['Tidak ada data yang hilang', `Worker dimatikan paksa di tengah proses: ${fmt(kill?.lost_messages)} pesan hilang dari 3 kali uji. Saat database mati, pesan dikembalikan ke antrean.`],
    ['Tidak ada data yang dibuang diam-diam', `${fmt(s.dead_count)} rekaman ditolak, masing-masing dengan alasan tertulis di q.dead.`],
    ['Benchmark dilaporkan apa adanya', steady200 ? `Termasuk yang tidak memenuhi target: laju 200 pesan/detik hanya tercapai ${fmt(steady200.avg_throughput_msg_s, 1)} pesan/detik.` : 'Lihat Kanal & benchmark.'],
  ];

  const faq: Array<[string, ReactNode, TabKey?]> = [
    ['Mana binding, route, dan topic exchange-nya?', <>kb.jobs bertipe direct (route per lembaga). kb.raw dan kb.clean bertipe topic dengan binding <code>raw.#</code>, <code>clean.#</code>, dan <code>clean.*.tinggi</code>. kb.dlx bertipe fanout ke q.dead.</>, 'topology'],
    ['Apakah pengambilannya benar-benar berkala?', <>Ya. APScheduler mengirim job tiap 5, 10, dan 15 menit. Terlihat di <code>docker compose logs scheduler</code> dan grafik message rate kb.jobs di RabbitMQ UI.</>],
    ['Kenapa data 2 tahun diputar ulang, bukan diambil langsung?', <>Feed BMKG hanya memuat 15 gempa terakhir, jadi data lama tidak bisa ditarik ulang. Arsip diunduh sekali, lalu <code>src/replay.py</code> mengirimnya ke exchange yang sama dengan data berkala. Bagi worker, keduanya tidak bisa dibedakan.</>],
    ['NLP-nya seperti apa? Kenapa tidak pakai model?', <>Berbasis aturan: pola teks dan kamus arah serta skala MMI. Teks lembaga pendek dan teratur, jadi aturan bisa dijelaskan dan diukur: {pct(nlp.bmkg_wilayah_parsed, nlp.bmkg_total)} Wilayah BMKG dan {pct(nlp.usgs_place_parsed, nlp.usgs_total)} place USGS terurai.</>, 'nlp'],
    ['Bagaimana tahu dua laporan itu gempa yang sama?', <>Selisih waktu ≤ 120 detik, jarak ≤ 150 km, selisih magnitudo ≤ 0,8, dan harus dari lembaga berbeda. Bila ada beberapa kandidat, dipilih skor selisih terkecil.</>, 'events'],
    ['Apa untungnya RabbitMQ dibanding sekuensial?', <>Bisa diskalakan ({seq && b8 ? `${fmt(seq.avg_throughput_msg_s, 1)} → ${fmt(b8.avg_throughput_msg_s, 1)} pesan/detik` : 'lihat benchmark'}), lembaga yang lambat tidak menahan yang lain, dan tahan worker mati. Harganya: latensi per pesan lebih tinggi saat antrean menumpuk.</>, 'topology'],
    ['Kenapa halaman ini memakai snapshot?', <>Lihat bagian Tentang snapshot di atas: Vercel berjalan di cloud dan tidak bisa menjangkau RabbitMQ dan PostgreSQL di laptop.</>],
    ['Apa keterbatasan sistem ini?', <>Kotak koordinat Indonesia berbentuk persegi, jadi gempa Filipina dan Timor Leste ikut masuk. GDACS memakai shakemap USGS, jadi bukan pengukuran independen ketiga. Nilai di tabel events diambil dari laporan pertama. Tingkat kepentingan adalah aturan internal, bukan peringatan dini resmi.</>],
  ];

  const steps: Array<[string, string]> = [
    ['Salin repo dan siapkan konfigurasi', 'git clone https://github.com/D3FAULT-web/aggregator-gempa-etl\ncd aggregator-gempa-etl\nCopy-Item .env.example .env'],
    ['Nyalakan 10 kontainer (perlu Docker Desktop)', 'docker compose up -d --build'],
    ['Pasang pustaka Python 3.12', 'pip install -r requirements.txt jupyterlab'],
    ['Putar ulang data 2 tahun', 'python -m src.replay --mode burst'],
    ['Cek hasil; antrean di localhost:15672', 'docker exec -it kbj_postgres psql -U postgres -d gempa_etl -c "SELECT count(*) FROM events;"'],
    ['Perbarui snapshot halaman ini', 'python scripts/export_snapshot.py'],
  ];

  const pipeline: Array<[string, string, string?]> = [
    ['Scheduler', 'job berkala'], ['kb.jobs', 'direct', 'x'], ['Extract', '3 worker'], ['kb.raw', 'topic', 'x'],
    ['Transform', 'skema + NLP'], ['kb.clean', 'topic', 'x'], ['Load', 'matching'], ['PostgreSQL', '4 tabel'],
  ];

  return (
    <article className="space-y-6">
      {/* Pembuka */}
      <header className="overflow-hidden rounded-3xl bg-slate-900 p-6 text-white sm:p-10">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs text-slate-200">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" /> Pipeline ETL berbasis RabbitMQ · BMKG, USGS, GDACS
        </div>
        <h1 className="mt-5 max-w-4xl text-[34px] font-semibold leading-[1.1] tracking-tight sm:text-5xl">
          Tiga lembaga mencatat gempa yang sama dengan cara berbeda.
          <span className="mt-1 block text-accent">Seismara menyatukannya.</span>
        </h1>
        <p className="mt-5 max-w-2xl text-[16px] leading-relaxed text-slate-300">
          Seismara mengambil laporan gempa dari tiga lembaga secara berkala, mengalirkannya lewat RabbitMQ, menyeragamkan teksnya, lalu memutuskan
          laporan mana yang sebenarnya satu gempa. Hasilnya: satu catatan per gempa, lengkap dengan versi setiap lembaga.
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

      {/* 1. Masalah */}
      <SectionHead id="masalah" num="1 · Masalah" title="Satu gempa, tiga catatan yang tidak cocok"
        lead="Tanpa penyatuan, gempa yang sama muncul tiga kali dengan waktu, angka, bahasa, dan nama tempat berbeda. Contoh nyata dari data kami:" />
      {t && (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[14px]">
              <thead className="text-xs text-slate-500">
                <tr>
                  <th className="pb-3 pr-4 font-normal">Lembaga</th>
                  <th className="pb-3 pr-4 font-normal">Format</th>
                  <th className="pb-3 pr-4 font-normal">Waktu tercatat</th>
                  <th className="pb-3 pr-4 font-normal">Magnitudo</th>
                  <th className="pb-3 pr-4 font-normal">Kedalaman</th>
                  <th className="pb-3 font-normal">Lokasi menurut lembaga</th>
                </tr>
              </thead>
              <tbody>
                {t.reports.map((r) => (
                  <tr key={r.source} className="border-t border-slate-200 align-top">
                    <td className="py-3 pr-4 font-semibold">{NAME[r.source]}</td>
                    <td className="py-3 pr-4 text-slate-600">{r.format.toUpperCase()}</td>
                    <td className="py-3 pr-4 font-mono text-[13px]">{r.clean.event_time.replace('T', ' ').replace('Z', '')}</td>
                    <td className="py-3 pr-4 font-mono text-[13px]">{r.clean.magnitude}</td>
                    <td className="py-3 pr-4 font-mono text-[13px]">{r.clean.depth_km} km</td>
                    <td className="py-3 font-mono text-[13px] text-slate-600">“{String(r.raw[RAW_TEXT[r.source]] ?? '')}”</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-5 rounded-2xl bg-slate-50 p-4 text-[15px]">
            Waktu berselisih 2 detik, magnitudo berbeda 0,3, kedalaman 10 km lawan 42 km, dan BMKG menyebut Sangihe sementara dua lembaga lain
            menyebut Filipina. Seismara harus tahu bahwa ketiganya <b>satu gempa yang sama</b>. Gempa inilah yang kita ikuti di seluruh halaman.
          </p>
        </Card>
      )}

      {/* 2. Input */}
      <SectionHead id="input" num="2 · Input" title="Data apa yang diambil, dari mana, dan bagaimana"
        lead={`Dua cara masuk, satu jalur. Data terbaru diambil berkala oleh scheduler. Data dua tahun (${snapshot.period}) diunduh sekali ke data/raw/ lalu diputar ulang oleh src/replay.py ke exchange yang sama.`} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {SOURCES.map((src) => (
          <Card key={src.key} className="!p-6">
            <div className="flex items-baseline justify-between gap-2">
              <div className="text-xl font-semibold">{src.name}</div>
              <div className="font-mono text-sm text-slate-500">{fmt(s.raw_by_source[src.key])} rekaman</div>
            </div>
            <div className="text-sm text-slate-500">{src.role}</div>
            <dl className="mt-4 space-y-3 text-[14px]">
              <div><dt className="text-xs text-slate-500">Diambil dari</dt><dd>{src.where}</dd></div>
              <div className="flex gap-6">
                <div><dt className="text-xs text-slate-500">Jadwal</dt><dd className="font-medium">{src.every}</dd></div>
                <div><dt className="text-xs text-slate-500">Format</dt><dd className="font-medium">{src.format}</dd></div>
                <div><dt className="text-xs text-slate-500">Bahasa</dt><dd className="font-medium">{src.lang}</dd></div>
              </div>
              <div><dt className="text-xs text-slate-500">Jenis data</dt><dd>{src.kinds}</dd></div>
            </dl>
          </Card>
        ))}
      </div>
      {t && (
        <Card>
          <h3 className="text-xl font-semibold">Seperti apa data yang diterima</h3>
          <p className="mt-1 text-slate-600">
            Payload asli gempa contoh, persis seperti dikirim lembaga. Kolom yang disorot adalah yang dibaca sistem; sisanya tetap disimpan di arsip.
          </p>
          <div className="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-3">
            {t.reports.map((r) => <RawPayload key={r.source} r={r} />)}
          </div>
        </Card>
      )}

      {/* 3. Proses */}
      <SectionHead id="proses" num="3 · Proses ETL" title="Empat tahap, masing-masing program terpisah"
        lead="Tahap-tahap tidak saling memanggil; mereka hanya bertukar pesan lewat RabbitMQ. Tahap yang lambat atau mati tidak menghentikan yang lain, dan Transform serta Load bisa digandakan tanpa mengubah kode." />
      <Card className="!p-5">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          {pipeline.map(([name, sub, ex], i) => (
            <div key={name} className="flex items-center gap-2">
              <div className={`rounded-xl px-3 py-2 ${ex ? 'border border-dashed border-slate-300 font-mono' : 'bg-slate-900 text-white'}`}>
                <div className="font-medium">{name}</div>
                <div className={`text-[11px] ${ex ? 'text-slate-500' : 'text-slate-300'}`}>{sub}</div>
              </div>
              {i < pipeline.length - 1 && <span className="text-slate-400" aria-hidden="true">→</span>}
            </div>
          ))}
        </div>
        <p className="mt-3 text-[13px] text-slate-500">
          Cabang lain: kb.raw juga ke Archive (salinan mentah), kb.clean juga ke Alert (hanya tingkat tinggi), dan pesan yang ditolak ke kb.dlx → q.dead.
        </p>
      </Card>

      <Step
        id="extract" num="E" lead="Extract + antrean" title="Diambil, dipecah, lalu diantrekan"
        more={<More onClick={() => onNavigate('topology')}>Topologi 4 exchange dan 8 queue</More>}
        aside={
          <Panel label="jalur pesan gempa contoh">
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
          Satu extract worker per lembaga mengambil data lewat HTTP, membaca formatnya (JSON, CSV, XML, GeoJSON), lalu memecahnya menjadi satu pesan
          per gempa dengan routing key <code>raw.&lt;lembaga&gt;.&lt;format&gt;</code>.
        </p>
        <p>
          <b>Route</b>: kb.jobs bertipe direct, jadi job BMKG hanya sampai ke worker BMKG. <b>Topic</b> dan <b>binding</b>: pola <code>raw.#</code> membuat satu pesan
          diterima dua antrean sekaligus (diolah dan diarsip); pola <code>clean.*.tinggi</code> membuat antrean alert hanya menerima kejadian tingkat tinggi.
        </p>
        <p>Pesan baru dihapus dari antrean (ack) setelah tersimpan, jadi worker yang mati di tengah jalan tidak menghilangkan data.</p>
        <Proof>RabbitMQ UI → Exchanges → kb.clean → Bindings.</Proof>
      </Step>

      <Step
        id="transform" num="T" lead="Transform + NLP" title="Diseragamkan menjadi 12 field yang sama"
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
                <p className="mt-2 text-xs text-slate-500">Oranye: nilai yang berbeda antar-lembaga.</p>
              </Panel>
            </div>
          ) : null
        }
      >
        <p>
          Transform mengubah semua laporan ke skema yang sama: waktu ke UTC, angka teks ke angka, dan teks lokasi bebas menjadi jarak, arah, dan nama
          tempat. Arah bahasa Inggris (SW, NNE) diterjemahkan; singkatan Kab. dan Kep. dipanjangkan; skala Romawi pada teks Dirasakan menjadi angka MMI.
        </p>
        <p>
          NLP-nya berbasis aturan (pola teks dan kamus), sehingga bisa dijelaskan dan diukur pada seluruh data, bukan contoh.
        </p>
        <p>
          Tingkat kepentingan dihitung di sini: <b>tinggi</b> bila M ≥ 6, MMI ≥ VI, ada tsunami, atau GDACS Orange/Red, lalu dimasukkan ke routing key.
          Data di luar Indonesia, dari masa depan, atau bukan gempa dikirim ke q.dead beserta alasannya.
        </p>
        <Proof><code>docker compose logs transform-worker</code>, atau Notebook 02.</Proof>
      </Step>

      <Step
        id="load" num="L" lead="Load + entity matching" title="Dicocokkan: laporan mana yang gempa yang sama"
        more={ev && <More onClick={() => onNavigate('events', ev.event_id)}>Buka gempa ini di Kejadian</More>}
        aside={
          t ? (
            <Panel label="perbandingan antar-lembaga untuk gempa contoh">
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
                    <td className="whitespace-nowrap">kecil = mirip</td>
                  </tr>
                </tbody>
              </table>
              <div className="mt-4 flex items-center gap-4 rounded-xl bg-white p-4">
                <span className="whitespace-nowrap font-mono text-3xl font-medium text-accent">{t.reports.length} → 1</span>
                <span className="text-[14px]">Semua pasangan lolos tiga batas, jadi {t.reports.length} laporan disimpan sebagai satu kejadian (event_id {t.event_id}).</span>
              </div>
            </Panel>
          ) : null
        }
      >
        <p>
          Load mencari kejadian dari lembaga lain dengan <b>selisih waktu ≤ 120 detik, jarak ≤ 150 km, dan selisih magnitudo ≤ 0,8</b>. Ketiganya harus
          terpenuhi. Bila ada beberapa kandidat, dipilih skor terkecil: Δwaktu/120 + jarak/150 + ΔM/0,8.
        </p>
        <p>
          Laporan dari lembaga yang sama tidak pernah digabung, agar gempa susulan tetap tercatat terpisah. Dua Load worker yang berjalan bersamaan
          dicegah membuat kejadian ganda dengan kunci (advisory lock) per jendela 10 menit.
        </p>
        <Proof><code>SELECT event_id, count(*) FROM event_reports GROUP BY 1 HAVING count(*) &gt; 1;</code></Proof>
      </Step>

      <Step
        id="simpan" num="DB" lead="PostgreSQL" title="Disimpan bertingkat, tanpa data dobel"
        aside={
          t && ev ? (
            <Panel label="baris yang dihasilkan gempa contoh">
              <div className="space-y-2.5 text-[13px]">
                {[
                  ['raw_archive', `${t.reports.length} baris JSONB`, ['payload mentah seperti di bagian Input']],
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
        <p>Polling atau replay berulang tidak membuat data dobel karena kunci unik (source, source_id). View <code>v_daily_earthquake_summary</code> merangkum gempa per hari.</p>
        <p className="text-sm text-slate-500">Magnitudo dan kedalaman di tabel events diambil dari laporan yang datang pertama; nilai asli setiap lembaga tetap ada di event_reports.</p>
        <Proof>jalankan replay dua kali: jumlah event_reports tidak berubah, hanya raw_archive yang bertambah.</Proof>
      </Step>

      {/* 4. Output */}
      <SectionHead id="output" num="4 · Output" title="Hasilnya: satu catatan per gempa yang bisa dipercaya"
        lead={`Seluruh data ${snapshot.period} setelah melewati pipeline.`} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Kejadian unik" value={fmt(s.events_count)} sub={`dari ${fmt(s.clean_reports_count)} laporan`} />
        <Stat label="Dikonfirmasi >1 lembaga" value={fmt(s.multi_source_confirmed_count)} sub={`2 lembaga ${fmt(s.two_source_count)} · 3 lembaga ${fmt(s.three_source_count)}`} hi />
        <Stat label="Peringatan tingkat tinggi" value={fmt(s.alerts_count)} sub="lewat clean.*.tinggi" />
        <Stat label="Ditolak dengan alasan" value={fmt(s.dead_count)} sub={Object.entries(s.dead_by_reason).map(([k, v]) => `${k} ${v}`).join(' · ')} />
        <Stat label="Wilayah BMKG terurai" value={pct(nlp.bmkg_wilayah_parsed, nlp.bmkg_total)} sub={`${fmt(nlp.bmkg_wilayah_parsed)} dari ${fmt(nlp.bmkg_total)}`} />
        <Stat label="Place USGS terurai" value={pct(nlp.usgs_place_parsed, nlp.usgs_total)} sub={`${fmt(nlp.usgs_place_parsed)} dari ${fmt(nlp.usgs_total)}`} />
        <Stat label="Throughput tertinggi" value={b8 ? `${fmt(b8.avg_throughput_msg_s, 0)}/dtk` : '-'} sub={seq && b1 ? `sekuensial ${fmt(seq.avg_throughput_msg_s, 0)} · 1 pasang ${fmt(b1.avg_throughput_msg_s, 0)}` : undefined} />
        <Stat label="Pesan hilang saat worker mati" value={fmt(kill?.lost_messages)} sub={slow ? `sumber lambat tidak menahan lain: ${fmt(slow.avg_duration_s, 1)} dtk` : undefined} />
      </div>
      <div className="flex flex-wrap gap-2">
        <More onClick={() => onNavigate('overview')}>Peta seluruh kejadian</More>
        <More onClick={() => onNavigate('events')}>Daftar kejadian dan pencocokan</More>
        <More onClick={() => onNavigate('topology')}>Enam skenario benchmark</More>
      </div>
      <Card>
        <h3 className="text-xl font-semibold">Kenapa hasilnya bisa dipercaya</h3>
        <div className="mt-4 divide-y divide-slate-200">
          {quality.map(([title, body]) => (
            <div key={title} className="grid grid-cols-1 gap-1 py-3 md:grid-cols-[18rem_minmax(0,1fr)] md:gap-6">
              <div className="font-semibold">{title}</div>
              <div className="text-slate-700">{body}</div>
            </div>
          ))}
        </div>
      </Card>

      {/* Snapshot */}
      <section id="snapshot" className="scroll-mt-6 rounded-3xl border border-amber-200 bg-amber-50 p-6 sm:p-8">
        <div className="text-sm font-semibold text-amber-800">Tentang snapshot</div>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight">Angka di situs ini adalah potret, bukan data live</h2>
        <div className="mt-4 grid grid-cols-1 gap-6 text-[15px] leading-relaxed text-slate-800 md:grid-cols-3">
          <div>
            <div className="font-semibold">Apa</div>
            <p className="mt-1">
              Isi PostgreSQL setelah seluruh data {snapshot.period} diproses, diekspor ke satu berkas JSON pada {formatUtcTimestamp(snapshot.generated_at).slice(0, 16)} UTC.
              Tidak ada angka yang diketik tangan.
            </p>
          </div>
          <div>
            <div className="font-semibold">Kenapa</div>
            <p className="mt-1">
              Pipeline berjalan di Docker pada laptop. Situs ini berjalan di Vercel (cloud), yang tidak bisa menjangkau RabbitMQ dan PostgreSQL di
              localhost. Snapshot juga membuat angka yang dibahas tetap sama selama penilaian.
            </p>
          </div>
          <div>
            <div className="font-semibold">Bagaimana dibuat ulang</div>
            <p className="mt-1">
              <code>scripts/export_snapshot.py</code> membaca database dan data mentah, lalu menulis <code>dashboard/src/data/etl_snapshot.json</code>. Proses
              yang sedang berjalan ditunjukkan langsung di RabbitMQ UI saat demo.
            </p>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="scroll-mt-6 rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="text-sm font-semibold text-accent">FAQ</div>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight">Pertanyaan yang sering muncul</h2>
        <div className="mt-5 divide-y divide-slate-200 border-y border-slate-200">
          {faq.map(([q, a, tab]) => (
            <details key={q} className="group py-1">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium">
                {q}
                <span className="text-xl text-slate-400 transition-transform group-open:rotate-45" aria-hidden="true">+</span>
              </summary>
              <div className="pb-4 pr-8 text-[15px] leading-relaxed text-slate-600">
                {a}
                {tab && <div className="mt-3"><More onClick={() => onNavigate(tab)}>Lihat detail</More></div>}
              </div>
            </details>
          ))}
        </div>
      </section>

      {/* Replikasi */}
      <section id="replikasi" className="scroll-mt-6 rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="text-sm font-semibold text-accent">Replikasi</div>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight">Menjalankan ulang di laptop sendiri</h2>
        <p className="mt-2 text-slate-600">Semua layanan berjalan di Docker; selain Docker Desktop dan Python, tidak ada yang perlu dipasang manual.</p>
        <ol className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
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
    </article>
  );
}
