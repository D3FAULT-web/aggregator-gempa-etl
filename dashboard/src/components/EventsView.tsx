import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { EtlSnapshot, SeverityLevel, UnifiedEvent } from '../types/etl';
import { computeMatchMetrics, filterUnifiedEvents, formatUtcTimestamp } from '../utils/seismicUtils';
import {
  Card, CardBody, CardHeader, Chip, EmptyRow, Page, Pagination, SELECT, SevBadge, Table, TD, TD_MONO, TD_R, TH, TH_R, num, usePaged,
} from './ui';

interface EventsViewProps {
  snapshot: EtlSnapshot;
  selectedEventId: number | null;
  onSelectEvent: (eventId: number) => void;
}

const NAME: Record<string, string> = { bmkg: 'BMKG', usgs: 'USGS', gdacs: 'GDACS' };

export function EventsView({ snapshot, selectedEventId, onSelectEvent }: EventsViewProps) {
  const [search, setSearch] = useState('');
  const [severity, setSeverity] = useState<'all' | SeverityLevel>('all');
  const [sourceMode, setSourceMode] = useState<'all' | 'multi' | 'three'>('multi');
  const [eventType, setEventType] = useState<'all' | string>('all');

  const filtered = useMemo(
    () => filterUnifiedEvents(snapshot.events, { search, severity, sourceMode, eventType }),
    [snapshot.events, search, severity, sourceMode, eventType]
  );
  const events = usePaged(filtered, 15);
  const samples = usePaged(snapshot.matching_eval_50.samples, 10);
  const resetPage = () => events.setPage(0);

  const activeEvent: UnifiedEvent | undefined = useMemo(() => {
    if (selectedEventId != null) {
      return snapshot.events.find((e) => e.event_id === selectedEventId) ?? filtered[0];
    }
    return snapshot.events.find((e) => e.source_count === 3) ?? filtered[0];
  }, [snapshot.events, selectedEventId, filtered]);

  const ev50 = snapshot.matching_eval_50;

  return (
    <Page
      title="Kejadian & pencocokan"
      description="Setiap baris adalah satu gempa setelah laporan dari lembaga berbeda digabung. Pilih satu kejadian untuk melihat laporan asli tiap lembaga dan selisih yang membuatnya dianggap gempa yang sama."
    >
      {activeEvent && (
        <Card>
          <CardHeader
            eyebrow={`Kejadian #${activeEvent.event_id} · ${activeEvent.source_count} lembaga`}
            title={`M${num(activeEvent.magnitude, 1)} · ${activeEvent.region}`}
            description={`${formatUtcTimestamp(activeEvent.event_time)} · ${num(activeEvent.lat, 2)}, ${num(activeEvent.lon, 2)} · kedalaman ${num(activeEvent.depth_km, 1)} km`}
            actions={<SevBadge sev={activeEvent.severity} />}
          />
          <CardBody className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            {activeEvent.reports.map((rep, idx) => {
              const base = activeEvent.reports[0];
              const m = idx > 0 ? computeMatchMetrics(base, rep) : null;
              return (
                <div key={`${rep.source}-${rep.source_id}`} className="rounded-2xl bg-slate-50 p-5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-semibold">{NAME[rep.source]}</span>
                    <span className="truncate font-mono text-xs text-slate-500">{rep.source_id}</span>
                  </div>
                  <div className="mt-2 text-[14px] font-medium leading-snug">{rep.region}</div>
                  <dl className="mt-4 grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[13px]">
                    <dt className="text-slate-500">Waktu UTC</dt><dd className="font-mono">{formatUtcTimestamp(rep.event_time).replace(' UTC', '')}</dd>
                    <dt className="text-slate-500">Koordinat</dt><dd className="font-mono">{num(rep.lat, 2)}, {num(rep.lon, 2)}</dd>
                    <dt className="text-slate-500">Kedalaman</dt><dd className="font-mono">{rep.depth_km == null ? '-' : `${num(rep.depth_km, 1)} km`}</dd>
                    <dt className="text-slate-500">Magnitudo</dt><dd className="font-mono">{num(rep.magnitude, 1)}</dd>
                    <dt className="text-slate-500">MMI</dt><dd className="font-mono">{rep.mmi_max ?? '-'}</dd>
                  </dl>
                  <div className="mt-4 border-t border-slate-200 pt-4 text-[13px]">
                    {m ? (
                      <div className="flex flex-wrap gap-2">
                        <Chip>Δ {num(m.dtSec)} dtk</Chip>
                        <Chip>{num(m.distKm, 1)} km</Chip>
                        <Chip>ΔM {num(m.dMag, 1)}</Chip>
                        <Chip tone="accent">skor {num(m.score, 3)}</Chip>
                      </div>
                    ) : (
                      <span className="text-slate-500">Laporan acuan; lembaga lain dibandingkan ke laporan ini.</span>
                    )}
                  </div>
                </div>
              );
            })}
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader
          title="Daftar kejadian"
          description="Cari berdasarkan wilayah atau ID lembaga, lalu klik baris untuk melihat detailnya di atas."
          actions={<Chip>{num(filtered.length)} hasil</Chip>}
        />
        <CardBody>
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            <label className="relative flex-1">
              <span className="sr-only">Cari kejadian</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => { setSearch(e.target.value); resetPage(); }}
                placeholder="Mis. Tanimbar atau us6000rjx3"
                className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-[13px] placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
            </label>
            <select aria-label="Jumlah lembaga" value={sourceMode} className={SELECT}
              onChange={(e) => { setSourceMode(e.target.value as 'all' | 'multi' | 'three'); resetPage(); }}>
              <option value="all">Semua kejadian</option>
              <option value="multi">Dicatat ≥ 2 lembaga</option>
              <option value="three">Dicatat 3 lembaga</option>
            </select>
            <select aria-label="Tingkat" value={severity} className={SELECT}
              onChange={(e) => { setSeverity(e.target.value as 'all' | SeverityLevel); resetPage(); }}>
              <option value="all">Semua tingkat</option>
              <option value="tinggi">Tinggi</option>
              <option value="sedang">Sedang</option>
              <option value="rendah">Rendah</option>
            </select>
            <select aria-label="Jenis" value={eventType} className={SELECT}
              onChange={(e) => { setEventType(e.target.value); resetPage(); }}>
              <option value="all">Semua jenis</option>
              <option value="gempa">Gempa</option>
              <option value="banjir">Banjir (GDACS)</option>
              <option value="gunung_api">Gunung api (GDACS)</option>
              <option value="siklon">Siklon (GDACS)</option>
            </select>
          </div>

          <div className="mt-6">
            <Table
              head={
                <>
                  <th className={TH}>Waktu UTC</th>
                  <th className={TH}>Wilayah</th>
                  <th className={TH_R}>M</th>
                  <th className={TH_R}>Kedalaman</th>
                  <th className={TH}>Lembaga</th>
                  <th className={TH}>Tingkat</th>
                </>
              }
            >
              {events.rows.length === 0 ? (
                <EmptyRow cols={6}>Tidak ada kejadian yang cocok dengan filter.</EmptyRow>
              ) : (
                events.rows.map((ev) => {
                  const active = activeEvent?.event_id === ev.event_id;
                  return (
                    <tr
                      key={ev.event_id}
                      onClick={() => { onSelectEvent(ev.event_id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                      className={`cursor-pointer transition-colors ${active ? 'bg-accent-soft' : 'hover:bg-slate-50'}`}
                    >
                      <td className={`${TD_MONO} text-slate-600`}>{formatUtcTimestamp(ev.event_time).replace(' UTC', '')}</td>
                      <td className={`${TD} font-medium`}>{ev.region}</td>
                      <td className={`${TD_R} font-semibold`}>{num(ev.magnitude, 1)}</td>
                      <td className={`${TD_R} text-slate-600`}>{num(ev.depth_km, 1)} km</td>
                      <td className={`${TD} whitespace-nowrap`}>{ev.sources.map((s) => NAME[s]).join(' + ')}</td>
                      <td className={TD}><SevBadge sev={ev.severity} /></td>
                    </tr>
                  );
                })
              )}
            </Table>
            <Pagination {...events} unit="kejadian" />
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="50 sampel pasangan untuk verifikasi manual"
          description={
            <>
              Diambil acak dari pasangan lintas lembaga. Semua sampel otomatis memenuhi ambang (waktu ≤ 120 dtk, jarak ≤ 150 km, ΔM ≤ 0,8), jadi
              presisi sebenarnya diukur dari pengecekan manual di <code>docs/charts/eval_50_samples.csv</code>.
            </>
          }
          actions={
            <>
              <Chip>rerata Δ {num(ev50.avg_dt_sec, 1)} dtk</Chip>
              <Chip>rerata {num(ev50.avg_dist_km, 1)} km</Chip>
              <Chip>rerata ΔM {num(ev50.avg_dmag, 2)}</Chip>
            </>
          }
        />
        <CardBody>
          <Table
            head={
              <>
                <th className={TH}>Kejadian</th>
                <th className={TH}>Pasangan</th>
                <th className={TH}>Wilayah</th>
                <th className={TH_R}>Δ waktu</th>
                <th className={TH_R}>Jarak</th>
                <th className={TH_R}>ΔM</th>
                <th className={TH_R}>Skor</th>
              </>
            }
          >
            {samples.rows.map((s) => (
              <tr key={`${s.event_id}-${s.pair}`} className="hover:bg-slate-50">
                <td className={`${TD_MONO} text-slate-600`}>#{s.event_id}</td>
                <td className={`${TD} whitespace-nowrap`}>{s.pair.replace('+', ' + ')}</td>
                <td className={TD}>{s.region}</td>
                <td className={TD_R}>{num(s.dt_sec)} dtk</td>
                <td className={TD_R}>{num(s.dist_km, 1)} km</td>
                <td className={TD_R}>{num(s.dmag, 1)}</td>
                <td className={TD_R}>{num(s.score, 3)}</td>
              </tr>
            ))}
          </Table>
          <Pagination {...samples} unit="sampel" />
        </CardBody>
      </Card>
    </Page>
  );
}
