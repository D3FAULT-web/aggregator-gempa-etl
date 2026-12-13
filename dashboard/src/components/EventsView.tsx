import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { EtlSnapshot, SeverityLevel, UnifiedEvent } from '../types/etl';
import { computeMatchMetrics, filterUnifiedEvents, formatUtcTimestamp } from '../utils/seismicUtils';

interface EventsViewProps {
  snapshot: EtlSnapshot;
  selectedEventId: number | null;
  onSelectEvent: (eventId: number) => void;
}

const SEV_TEXT: Record<SeverityLevel, string> = {
  tinggi: 'text-red-700 font-semibold',
  sedang: 'text-amber-700 font-semibold',
  rendah: 'text-emerald-700 font-medium',
};

export function EventsView({ snapshot, selectedEventId, onSelectEvent }: EventsViewProps) {
  const [search, setSearch] = useState('');
  const [severity, setSeverity] = useState<'all' | SeverityLevel>('all');
  const [sourceMode, setSourceMode] = useState<'all' | 'multi' | 'three'>('multi');
  const [eventType, setEventType] = useState<'all' | string>('all');
  const [page, setPage] = useState(0);

  const filtered = useMemo(
    () => filterUnifiedEvents(snapshot.events, { search, severity, sourceMode, eventType }),
    [snapshot.events, search, severity, sourceMode, eventType]
  );

  const pageSize = 20;
  const paged = filtered.slice(page * pageSize, (page + 1) * pageSize);

  const activeEvent: UnifiedEvent | undefined = useMemo(() => {
    if (selectedEventId != null) {
      return snapshot.events.find((e) => e.event_id === selectedEventId) ?? filtered[0];
    }
    return snapshot.events.find((e) => e.source_count === 3) ?? filtered[0];
  }, [snapshot.events, selectedEventId, filtered]);

  return (
    <div className="space-y-6">
      {/* Filter Toolbar */}
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder="Cari wilayah atau ID sumber (mis. Tanimbar, us6000rjx3)..."
              aria-label="Cari kejadian gempa"
              className="w-full rounded-md border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter jumlah lembaga"
              value={sourceMode}
              onChange={(e) => {
                setSourceMode(e.target.value as 'all' | 'multi' | 'three');
                setPage(0);
              }}
              className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="all">Semua Kejadian</option>
              <option value="multi">Terkonfirmasi &ge;2 Lembaga</option>
              <option value="three">Terkonfirmasi 3 Lembaga (BMKG+USGS+GDACS)</option>
            </select>

            <select
              aria-label="Filter tingkat kepentingan"
              value={severity}
              onChange={(e) => {
                setSeverity(e.target.value as 'all' | SeverityLevel);
                setPage(0);
              }}
              className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="all">Semua Severity</option>
              <option value="tinggi">Tinggi</option>
              <option value="sedang">Sedang</option>
              <option value="rendah">Rendah</option>
            </select>

            <select
              aria-label="Filter jenis kejadian"
              value={eventType}
              onChange={(e) => {
                setEventType(e.target.value);
                setPage(0);
              }}
              className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="all">Semua Jenis</option>
              <option value="gempa">Gempa</option>
              <option value="banjir">Banjir (GDACS)</option>
              <option value="gunung_api">Gunung Api (GDACS)</option>
              <option value="siklon">Siklon (GDACS)</option>
            </select>
          </div>
        </div>
      </section>

      {/* Active Event Entity Matching Inspector */}
      {activeEvent && (
        <section className="rounded-lg border border-slate-200 bg-white p-5" aria-label="Jejak Entity Matching Lintas Lembaga">
          <div className="flex flex-col gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-xs font-medium text-slate-500">
                Inspeksi Entity Matching (Event #{activeEvent.event_id}) · {activeEvent.source_count} Sumber
              </div>
              <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                M {activeEvent.magnitude.toFixed(1)} · {activeEvent.region}
              </h2>
            </div>
            <div className="text-xs text-slate-600 font-mono tabular-nums">
              {formatUtcTimestamp(activeEvent.event_time)} · {activeEvent.lat}, {activeEvent.lon} · Kedalaman {activeEvent.depth_km} km
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 divide-y divide-slate-200 md:grid-cols-3 md:divide-y-0 md:divide-x">
            {activeEvent.reports.map((rep, idx) => {
              const base = activeEvent.reports[0];
              const metrics = idx > 0 ? computeMatchMetrics(base, rep) : null;
              return (
                <div key={`${rep.source}-${rep.source_id}`} className="py-3 md:py-0 md:px-4 first:md:pl-0 last:md:pr-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-900">
                      {rep.source}
                    </span>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">{rep.source_id}</span>
                  </div>
                  <div className="mt-2 space-y-1 text-xs text-slate-700">
                    <div className="font-medium text-slate-900">{rep.region}</div>
                    <div className="font-mono tabular-nums">Waktu: {formatUtcTimestamp(rep.event_time)}</div>
                    <div className="font-mono tabular-nums">
                      Episenter: {rep.lat}, {rep.lon} · Depth: {rep.depth_km ?? '-'} km
                    </div>
                    <div className="font-mono tabular-nums">
                      Magnitudo: {rep.magnitude ?? '-'} · MMI: {rep.mmi_max ?? '-'}
                    </div>
                  </div>
                  {metrics && (
                    <div className="mt-3 border-t border-slate-100 pt-2 font-mono text-[11px] text-slate-600 tabular-nums">
                      Selisih vs {base.source.toUpperCase()}: dt={metrics.dtSec}s · Haversine={metrics.distKm} km · dMag={metrics.dMag} · skor={metrics.score}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* High-Density Events Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900">
            Daftar Kejadian Terpadu ({filtered.length.toLocaleString('id-ID')} hasil)
          </h3>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="rounded border border-slate-200 px-2.5 py-1 font-medium text-slate-700 disabled:opacity-40 hover:bg-slate-50"
            >
              Sebelumnya
            </button>
            <span className="font-mono text-slate-600 tabular-nums">
              Hal {page + 1} / {Math.max(1, Math.ceil(filtered.length / pageSize))}
            </span>
            <button
              type="button"
              disabled={(page + 1) * pageSize >= filtered.length}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-slate-200 px-2.5 py-1 font-medium text-slate-700 disabled:opacity-40 hover:bg-slate-50"
            >
              Berikutnya
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-2.5 font-semibold">Waktu (UTC)</th>
                <th className="px-4 py-2.5 font-semibold">Wilayah Terstruktur</th>
                <th className="px-4 py-2.5 font-semibold text-right">Mag</th>
                <th className="px-4 py-2.5 font-semibold text-right">Depth</th>
                <th className="px-4 py-2.5 font-semibold text-center">Sumber</th>
                <th className="px-4 py-2.5 font-semibold">Severity</th>
                <th className="px-4 py-2.5 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paged.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Tidak ada kejadian yang sesuai dengan filter pencarian.
                  </td>
                </tr>
              ) : (
                paged.map((ev) => {
                  const isActive = activeEvent?.event_id === ev.event_id;
                  return (
                    <tr
                      key={ev.event_id}
                      className={`h-10 transition-colors ${isActive ? 'bg-slate-100/80' : 'hover:bg-slate-50'}`}
                    >
                      <td className="whitespace-nowrap px-4 py-2 font-mono text-slate-600 tabular-nums">
                        {ev.event_time}
                      </td>
                      <td className="max-w-xs truncate px-4 py-2 font-medium text-slate-900">
                        {ev.region}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {ev.magnitude.toFixed(1)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-right font-mono text-slate-600 tabular-nums">
                        {ev.depth_km.toFixed(1)} km
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-center font-mono text-slate-700">
                        {ev.sources.map((s) => s.toUpperCase()).join(' + ')}
                      </td>
                      <td className={`whitespace-nowrap px-4 py-2 capitalize ${SEV_TEXT[ev.severity]}`}>
                        {ev.severity}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => onSelectEvent(ev.event_id)}
                          className="font-medium text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900"
                        >
                          Lacak
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 50-Sample Precision Evaluation Table */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-1 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              50 Sampel Acak Pasangan Lintas Lembaga untuk Verifikasi Manual
            </h3>
            <p className="text-xs text-slate-500">
              Ambang batas: selisih waktu &le; 120 dtk, jarak Haversine &le; 150 km, selisih magnitudo &le; 0,8. Semua sampel memenuhi ambang secara otomatis; presisi sebenarnya diukur dari cek manual di docs/charts/eval_50_samples.csv.
            </p>
          </div>
          <div className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
            Rerata dt={snapshot.matching_eval_50.avg_dt_sec}s · Rerata jarak={snapshot.matching_eval_50.avg_dist_km} km
          </div>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-3 py-2 font-semibold">Event ID</th>
                <th className="px-3 py-2 font-semibold">Pasangan Lembaga</th>
                <th className="px-3 py-2 font-semibold">Wilayah</th>
                <th className="px-3 py-2 font-semibold text-right">dt (dtk)</th>
                <th className="px-3 py-2 font-semibold text-right">Jarak (km)</th>
                <th className="px-3 py-2 font-semibold text-right">dMag</th>
                <th className="px-3 py-2 font-semibold text-right">Skor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.matching_eval_50.samples.slice(0, 12).map((s) => (
                <tr key={s.event_id} className="h-9 hover:bg-slate-50">
                  <td className="px-3 py-1.5 font-mono text-slate-700 tabular-nums">#{s.event_id}</td>
                  <td className="px-3 py-1.5 font-mono text-slate-800">{s.pair}</td>
                  <td className="max-w-xs truncate px-3 py-1.5 text-slate-700">{s.region}</td>
                  <td className="px-3 py-1.5 text-right font-mono tabular-nums">{s.dt_sec}</td>
                  <td className="px-3 py-1.5 text-right font-mono tabular-nums">{s.dist_km}</td>
                  <td className="px-3 py-1.5 text-right font-mono tabular-nums">{s.dmag}</td>
                  <td className="px-3 py-1.5 text-right font-mono tabular-nums">{s.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
