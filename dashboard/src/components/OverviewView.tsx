import { useMemo, useState, type MouseEvent } from 'react';
import type { EtlSnapshot, MapPointTuple, SeverityLevel } from '../types/etl';
import land from '../data/land_indonesia.json';
import { filterMapPoints, formatUtcTimestamp, projectToMapSvg } from '../utils/seismicUtils';
import { Card, CardBody, CardHeader, Chip, LinkButton, Page, Pagination, Segmented, SevBadge, Stat, StatGrid, Toggle, num, usePaged } from './ui';

interface OverviewViewProps {
  snapshot: EtlSnapshot;
  onInspectEvent: (eventId: number) => void;
}

const SEV_COLOR: Record<number, string> = {
  0: '#0284C7',
  1: '#D97706',
  2: '#DC2626',
};

const W = 920;
const H = 360;
const SEV_LABEL = ['Rendah', 'Sedang', 'Tinggi'];
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const LAND = land as Array<{ c: string; p: number[][] }>;

function EpicenterMap({
  points, loadedIds, onInspectEvent,
}: { points: MapPointTuple[]; loadedIds: Set<number>; onInspectEvent: (id: number) => void }) {
  const [hover, setHover] = useState<MapPointTuple | null>(null);

  const landPaths = useMemo(
    () =>
      LAND.map((ring) => ({
        id: ring.c === 'Indonesia',
        d: ring.p.map(([lon, lat], i) => {
          const { x, y } = projectToMapSvg(lat, lon, W, H, 24);
          return `${i ? 'L' : 'M'}${x} ${y}`;
        }).join('') + 'Z',
      })),
    []
  );
  const projected = useMemo(() => points.map((pt) => ({ pt, ...projectToMapSvg(pt[0], pt[1], W, H, 24) })), [points]);

  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    const ctm = svg.getScreenCTM();
    if (!ctm) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    let best: (typeof projected)[number] | null = null;
    let bestD = 100; // radius 10 unit SVG, dikuadratkan
    for (const q of projected) {
      const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
      // pilih yang terdekat; bila sama dekat, utamakan magnitudo lebih besar
      if (d < bestD || (best && d === bestD && q.pt[2] > best.pt[2])) {
        best = q;
        bestD = d;
      }
    }
    setHover(best ? best.pt : null);
  };

  const hp = hover ? projectToMapSvg(hover[0], hover[1], W, H, 24) : null;
  const canOpen = hover ? loadedIds.has(hover[6]) : false;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-sky-50/60">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={`block h-auto w-full ${canOpen ? 'cursor-pointer' : ''}`}
        role="img"
        aria-label="Peta sebaran episenter gempa Indonesia. Arahkan kursor ke titik untuk detail."
        data-testid="epicenter-map-svg"
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
        onClick={() => hover && canOpen && onInspectEvent(hover[6])}
      >
        <defs>
          <clipPath id="map-area"><rect x="0" y="0" width={W} height={H} /></clipPath>
        </defs>
        <g clipPath="url(#map-area)">
          {landPaths.map((l, i) => (
            <path key={i} d={l.d} fill={l.id ? '#e7e5e4' : '#f1f0ee'} stroke={l.id ? '#a8a29e' : '#d6d3d1'} strokeWidth="0.6" />
          ))}
        </g>
        {[95, 105, 115, 125, 135].map((lon) => {
          const p = projectToMapSvg(-2, lon, W, H, 24);
          return (
            <text key={lon} x={p.x} y={H - 6} textAnchor="middle" fontSize="10" fill="#71717a" fontFamily="Geist Mono">
              {lon}°BT
            </text>
          );
        })}
        {[5, 0, -5, -10].map((lat) => {
          const p = projectToMapSvg(lat, 115, W, H, 24);
          return (
            <text key={lat} x={6} y={p.y + 3} fontSize="10" fill="#71717a" fontFamily="Geist Mono">
              {lat === 0 ? '0°' : lat > 0 ? `${lat}°LU` : `${-lat}°LS`}
            </text>
          );
        })}
        {projected.map(({ pt, x, y }, idx) => {
          const isHigh = pt[3] === 2;
          const isMulti = pt[4] > 1;
          return (
            <circle
              key={idx}
              cx={x}
              cy={y}
              r={isHigh ? 4.2 : isMulti ? 2.6 : 1.8}
              fill={SEV_COLOR[pt[3]] ?? '#0284C7'}
              fillOpacity={isHigh ? 0.9 : isMulti ? 0.7 : 0.45}
              stroke={pt[4] === 3 ? '#18181b' : 'none'}
              strokeWidth={pt[4] === 3 ? 0.9 : 0}
            />
          );
        })}
        {hp && <circle cx={hp.x} cy={hp.y} r={8} fill="none" stroke="#18181b" strokeWidth="1.5" />}
      </svg>

      {hover && hp && (
        <div
          className="pointer-events-none absolute z-10 w-64 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-lg"
          style={{
            left: `${(hp.x / W) * 100}%`,
            top: `${(hp.y / H) * 100}%`,
            transform: `translate(${hp.x > W * 0.65 ? 'calc(-100% - 12px)' : '12px'}, ${hp.y > H * 0.55 ? 'calc(-100% - 12px)' : '12px'})`,
          }}
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-base font-semibold">M{hover[2].toFixed(1)}</span>
            <span className="rounded-full px-2 py-0.5 text-[11px] font-medium text-white" style={{ background: SEV_COLOR[hover[3]] }}>
              {SEV_LABEL[hover[3]]}
            </span>
          </div>
          <div className="mt-1 text-[13px] font-medium leading-snug text-slate-900">{hover[8] || 'Wilayah tidak tersedia'}</div>
          <div className="mt-1 font-mono text-slate-500">{hover[7]} UTC</div>
          <div className="mt-0.5 font-mono text-slate-500">{hover[0].toFixed(2)}, {hover[1].toFixed(2)} · {hover[5]}</div>
          <div className="mt-2 border-t border-slate-100 pt-2 text-slate-600">
            Dicatat {hover[4]} lembaga{canOpen ? ' · klik untuk detail' : ''}
          </div>
        </div>
      )}
    </div>
  );
}

export function OverviewView({ snapshot, onInspectEvent }: OverviewViewProps) {
  const [mapSeverity, setMapSeverity] = useState<'all' | SeverityLevel>('all');
  const [multiOnly, setMultiOnly] = useState(false);

  const visiblePoints = useMemo(
    () => filterMapPoints(snapshot.map_points, mapSeverity, multiOnly),
    [snapshot.map_points, mapSeverity, multiOnly]
  );
  const loadedIds = useMemo(() => new Set(snapshot.events.map((e) => e.event_id)), [snapshot.events]);
  const maxMonthly = useMemo(() => Math.max(...snapshot.monthly_summary.map((m) => m.total_events), 1), [snapshot.monthly_summary]);
  const topMultiEvent = useMemo(
    () => snapshot.events.find((e) => e.source_count === 3 && e.severity === 'tinggi') ?? snapshot.events[0],
    [snapshot.events]
  );
  const alerts = usePaged(snapshot.alerts, 6);
  // rentang kolom per tahun untuk label sumbu: [tahun, kolom awal, jumlah bulan]
  const years = useMemo(() => {
    const out: Array<[string, number, number]> = [];
    snapshot.monthly_summary.forEach((m, i) => {
      const y = m.month.slice(0, 4);
      const last = out[out.length - 1];
      if (last && last[0] === y) last[2] += 1;
      else out.push([y, i, 1]);
    });
    return out;
  }, [snapshot.monthly_summary]);
  const s = snapshot.summary;

  return (
    <Page
      title="Peta & ringkasan"
      description={`Seluruh kejadian ${snapshot.period} setelah dicocokkan antar-lembaga. Arahkan kursor ke titik di peta untuk melihat detailnya, klik untuk membukanya di halaman Kejadian.`}
    >
      <StatGrid>
        <Stat label="Rekaman mentah" value={num(s.raw_total)} sub={`BMKG ${num(s.raw_by_source.bmkg)} · USGS ${num(s.raw_by_source.usgs)} · GDACS ${num(s.raw_by_source.gdacs)}`} />
        <Stat label="Laporan tersimpan" value={num(s.clean_reports_count)} sub={`${num(s.dead_count)} ditolak · tanpa duplikat`} />
        <Stat label="Kejadian unik" value={num(s.events_count)} sub={`gempa ${num(s.events_by_type.gempa ?? 0)} · non-gempa ${num(s.events_count - (s.events_by_type.gempa ?? 0))}`} />
        <Stat label="Dikonfirmasi >1 lembaga" value={num(s.multi_source_confirmed_count)} sub={`2 lembaga ${num(s.two_source_count)} · 3 lembaga ${num(s.three_source_count)}`} hi />
      </StatGrid>

      <Card>
        <CardHeader
          title="Sebaran episenter"
          description={`Menampilkan ${num(visiblePoints.length)} dari ${num(snapshot.map_points.length)} kejadian.`}
          actions={
            <>
              <Segmented
                label="Filter tingkat"
                value={mapSeverity}
                onChange={setMapSeverity}
                options={[['all', 'Semua'], ['tinggi', 'Tinggi'], ['sedang', 'Sedang'], ['rendah', 'Rendah']]}
              />
              <Toggle pressed={multiOnly} onClick={() => setMultiOnly((v) => !v)}>Hanya &gt;1 lembaga</Toggle>
            </>
          }
        />
        <CardBody>
          <EpicenterMap points={visiblePoints} loadedIds={loadedIds} onInspectEvent={onInspectEvent} />
          <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-slate-600">
              <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-red-600" /> Tinggi (M ≥ 6, tsunami, GDACS Orange/Red)</span>
              <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-amber-600" /> Sedang (M ≥ 5, MMI ≥ IV)</span>
              <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-sky-600" /> Rendah</span>
              <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full border border-slate-900" /> Dicatat 3 lembaga</span>
            </div>
            {topMultiEvent && (
              <LinkButton onClick={() => onInspectEvent(topMultiEvent.event_id)}>
                Contoh 3 lembaga: M{num(topMultiEvent.magnitude, 1)}
              </LinkButton>
            )}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Kejadian per bulan"
          description="Batang terang: semua kejadian. Batang gelap: yang dicatat lebih dari satu lembaga. Arahkan kursor ke batang untuk angka lengkapnya."
          actions={<Chip>{num(snapshot.monthly_summary.length)} bulan</Chip>}
        />
        <CardBody>
          <div className="overflow-x-auto">
            <div
              className="grid min-w-[560px] items-end gap-1"
              style={{ gridTemplateColumns: `repeat(${snapshot.monthly_summary.length}, minmax(0, 1fr))` }}
              aria-label="Grafik kejadian per bulan"
            >
              {snapshot.monthly_summary.map((m) => (
                <div key={m.month} className="flex flex-col items-center"
                  title={`${m.month}: ${m.total_events} kejadian, ${m.multi_source_confirmed} lintas lembaga, M maks ${m.max_magnitude}`}>
                  <div className="flex h-52 w-full flex-col items-center justify-end">
                    <span className="mb-1 font-mono text-[11px] tabular-nums text-slate-500">{m.total_events}</span>
                    <div className="flex w-full items-end rounded-t-md bg-slate-200" style={{ height: `${Math.max(3, (m.total_events / maxMonthly) * 176)}px` }}>
                      <div className="w-full rounded-t-md bg-slate-900" style={{ height: `${m.total_events ? (m.multi_source_confirmed / m.total_events) * 100 : 0}%` }} />
                    </div>
                  </div>
                </div>
              ))}
              {snapshot.monthly_summary.map((m) => (
                <div key={`l-${m.month}`} className="mt-2 text-center text-[11px] font-medium text-slate-600">
                  {BULAN[Number(m.month.slice(5, 7)) - 1]}
                </div>
              ))}
              {years.map(([y, start, span]) => (
                <div key={y} className="mx-0.5 mt-2 border-t-2 border-slate-300 pt-1 text-center text-xs font-semibold text-slate-700"
                  style={{ gridColumn: `${start + 1} / span ${span}` }}>
                  {y}
                </div>
              ))}
            </div>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Peringatan tingkat tinggi"
          description={<>Kejadian bertingkat tinggi yang diterima antrean q.alert lewat binding <code>clean.*.tinggi</code>, terbaru lebih dulu.</>}
          actions={<Chip>{num(s.alerts_count)} alert</Chip>}
        />
        <CardBody>
          <ul className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
            {alerts.rows.map((a) => (
              <li key={a.alert_id} className="flex flex-col rounded-2xl border border-slate-200 p-5">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-lg font-semibold">M{num(a.magnitude, 1)}</span>
                  <SevBadge sev={a.severity} />
                </div>
                <div className="mt-2 grow text-[14px] font-medium leading-snug">{a.region}</div>
                <div className="mt-3 font-mono text-xs text-slate-500">
                  {a.source.toUpperCase()} · {formatUtcTimestamp(a.event_time).slice(0, 16)} UTC
                </div>
              </li>
            ))}
          </ul>
          <Pagination {...alerts} unit="alert" />
        </CardBody>
      </Card>
    </Page>
  );
}
