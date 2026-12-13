import { useMemo, useState, type MouseEvent } from 'react';
import type { EtlSnapshot, MapPointTuple, SeverityLevel } from '../types/etl';
import land from '../data/land_indonesia.json';
import { filterMapPoints, formatUtcTimestamp, projectToMapSvg } from '../utils/seismicUtils';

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
    <div className="relative mt-4 overflow-hidden rounded-xl border border-slate-200 bg-sky-50/60">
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

  const maxMonthly = useMemo(
    () => Math.max(...snapshot.monthly_summary.map((m) => m.total_events), 1),
    [snapshot.monthly_summary]
  );

  const topMultiEvent = useMemo(
    () => snapshot.events.find((e) => e.source_count === 3) ?? snapshot.events[0],
    [snapshot.events]
  );

  const { summary } = snapshot;

  return (
    <div className="space-y-6">
      {/* 4-column KPI Strip */}
      <section aria-label="Ringkasan Metrik Pipeline" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Rekaman Mentah Dataset (data/raw)</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.raw_total.toLocaleString('id-ID')}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 tabular-nums">
            <span>BMKG {summary.raw_by_source.bmkg.toLocaleString('id-ID')}</span>
            <span aria-hidden="true">·</span>
            <span>USGS {summary.raw_by_source.usgs.toLocaleString('id-ID')}</span>
            <span aria-hidden="true">·</span>
            <span>GDACS {summary.raw_by_source.gdacs.toLocaleString('id-ID')}</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Laporan Valid (event_reports)</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.clean_reports_count.toLocaleString('id-ID')}
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500 tabular-nums whitespace-nowrap overflow-hidden">
            <span>Ditolak: {summary.dead_count}</span>
            <span aria-hidden="true">·</span>
            <span>Idempoten uq_source_report</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Kejadian Terpadu (events)</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.events_count.toLocaleString('id-ID')}
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500 tabular-nums whitespace-nowrap overflow-hidden">
            <span>Gempa {summary.events_by_type.gempa?.toLocaleString('id-ID') ?? 0}</span>
            <span aria-hidden="true">·</span>
            <span>Non-gempa {summary.events_count - (summary.events_by_type.gempa ?? 0)}</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Terkonfirmasi Lintas Lembaga</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.multi_source_confirmed_count.toLocaleString('id-ID')}
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
            <span>3 sumber: {summary.three_source_count}</span>
            <span aria-hidden="true">·</span>
            <span>2 sumber: {summary.two_source_count.toLocaleString('id-ID')}</span>
            <span aria-hidden="true">·</span>
            <span className="text-red-700 font-medium">{summary.alerts_count} alert</span>
          </div>
        </div>
      </section>

      {/* Primary Focal Anchor: Interactive Indonesia Seismic Map */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Sebaran Episenter Wilayah Indonesia (1 Des 2024 - 30 Nov 2026)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              Arahkan kursor ke titik untuk melihat detail · Menampilkan {visiblePoints.length.toLocaleString('id-ID')} dari {snapshot.map_points.length.toLocaleString('id-ID')} kejadian terpadu
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label="Filter tingkat kepentingan peta">
              {(['all', 'tinggi', 'sedang', 'rendah'] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setMapSeverity(sev)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    mapSeverity === sev
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sev === 'all' ? 'Semua' : sev.charAt(0).toUpperCase() + sev.slice(1)}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setMultiOnly((v) => !v)}
              aria-pressed={multiOnly}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                multiOnly
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Lintas Lembaga (&gt;1)
            </button>
          </div>
        </div>

        <EpicenterMap points={visiblePoints} loadedIds={loadedIds} onInspectEvent={onInspectEvent} />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-red-600" /> Tinggi (M &ge; 6,0 / Tsunami / Orange-Red)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-600" /> Sedang (M &ge; 5,0 / MMI &ge; IV)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-sky-600" /> Rendah
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full border border-slate-900" /> Tercatat 3 lembaga
            </span>
          </div>
          {topMultiEvent && (
            <button
              type="button"
              onClick={() => onInspectEvent(topMultiEvent.event_id)}
              className="font-medium text-slate-900 underline decoration-slate-300 underline-offset-4 hover:decoration-slate-900 whitespace-nowrap"
            >
              Lacak contoh gempa 3 lembaga: M {topMultiEvent.magnitude} {topMultiEvent.region}
            </button>
          )}
        </div>
      </section>

      {/* Secondary Row: 24-Month Summary Chart + Recent High Alerts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Ringkasan Bulanan Kejadian Gempa (v_daily_earthquake_summary)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Agregasi 24 bulan · Batang terang: total kejadian, batang gelap: terkonfirmasi &gt; 1 lembaga
              </p>
            </div>
          </div>

          <div className="mt-5 flex h-52 items-end gap-1.5 overflow-x-auto pb-1" aria-label="Grafik batang bulanan gempa bumi">
            {snapshot.monthly_summary.map((m) => {
              const totalH = Math.max(8, Math.round((m.total_events / maxMonthly) * 165));
              const multiH = Math.max(3, Math.round((m.multi_source_confirmed / maxMonthly) * 165));
              return (
                <div key={m.month} className="group flex min-w-[26px] flex-1 flex-col items-center">
                  <span className="mb-1 font-mono text-[10px] text-slate-500 tabular-nums">
                    {m.total_events}
                  </span>
                  <div className="relative flex w-full max-w-[22px] items-end justify-center rounded-t bg-slate-200" style={{ height: `${totalH}px` }}>
                    <div
                      className="w-full rounded-t bg-slate-900"
                      style={{ height: `${multiH}px` }}
                      title={`${m.month}: ${m.total_events} gempa (${m.multi_source_confirmed} lintas lembaga, M maks ${m.max_magnitude})`}
                    />
                  </div>
                  <span className="mt-1.5 font-mono text-[10px] text-slate-500 tabular-nums">
                    {m.month.slice(2)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-semibold text-slate-900">Peringatan Tinggi Terbaru (alerts)</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Hasil wildcard routing <code className="text-slate-700">clean.*.tinggi</code> ({summary.alerts_count} rekaman)
            </p>
          </div>
          <ul className="mt-3 divide-y divide-slate-100">
            {snapshot.alerts.slice(0, 6).map((a) => (
              <li key={a.alert_id} className="py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-red-700 tabular-nums">
                    M {a.magnitude?.toFixed(1) ?? '-'}
                  </span>
                  <span className="font-mono text-slate-500 tabular-nums">
                    {a.source.toUpperCase()} · {formatUtcTimestamp(a.event_time).slice(0, 16)}
                  </span>
                </div>
                <div className="mt-1 truncate font-medium text-slate-800">{a.region}</div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
