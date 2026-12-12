import type { EtlSnapshot } from '../types/etl';
import { formatPct } from '../utils/seismicUtils';

interface NlpDlqViewProps {
  snapshot: EtlSnapshot;
}

export function NlpDlqView({ snapshot }: NlpDlqViewProps) {
  const { stats, examples } = snapshot.nlp;

  return (
    <div className="space-y-6">
      {/* NLP Coverage Summary */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">NLP Lokasi BMKG (Regex)</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatPct(stats.bmkg_wilayah_parsed, stats.bmkg_total)}
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            {stats.bmkg_wilayah_parsed.toLocaleString('id-ID')} / {stats.bmkg_total.toLocaleString('id-ID')} rekaman
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">NLP Skala MMI Dirasakan</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatPct(stats.bmkg_dirasakan_parsed, stats.bmkg_total)}
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            {stats.bmkg_dirasakan_parsed.toLocaleString('id-ID')} / {stats.bmkg_total.toLocaleString('id-ID')} rekaman
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Terjemahan Arah USGS (16 Arah)</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatPct(stats.usgs_place_parsed, stats.usgs_total)}
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            {stats.usgs_place_parsed.toLocaleString('id-ID')} / {stats.usgs_total.toLocaleString('id-ID')} rekaman
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Ditolak ke q.dead (kb.dlx)</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-red-700 tabular-nums">
            {snapshot.summary.dead_count}
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            luar_wilayah: {snapshot.summary.dead_by_reason.luar_wilayah ?? 0} · bukan_gempa: {snapshot.summary.dead_by_reason.bukan_gempa ?? 0}
          </div>
        </div>
      </section>

      {/* Before / After NLP Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Contoh Normalisasi Teks Dua Bahasa (Sebelum &rarr; Sesudah Tahap Transform)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-2.5 font-semibold">Sumber</th>
                <th className="px-4 py-2.5 font-semibold">Teks Mentah (Wilayah / place / deskripsi)</th>
                <th className="px-4 py-2.5 font-semibold">Dirasakan / Level</th>
                <th className="px-4 py-2.5 font-semibold">Hasil Terstruktur (region)</th>
                <th className="px-4 py-2.5 font-semibold text-right">mmi_max</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {examples.map((ex) => (
                <tr key={`${ex.source}-${ex.source_id}`} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-slate-900">
                    {ex.source.toUpperCase()}
                  </td>
                  <td className="max-w-xs px-4 py-2.5 text-slate-600">{ex.raw_location}</td>
                  <td className="max-w-xs px-4 py-2.5 text-slate-600">{ex.raw_felt}</td>
                  <td className="max-w-xs px-4 py-2.5 font-medium text-slate-900">{ex.clean_region}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                    {ex.mmi_max ?? 'null'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Dead-Letter Queue Records Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Inspeksi Antrean Mati q.dead (Fanout kb.dlx · {snapshot.dead_letter_records.length} Rekaman)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Seluruh rekaman tidak valid tetap tersimpan di <code className="text-slate-700">raw_archive</code> sebagai jejak audit.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-2.5 font-semibold">Sumber</th>
                <th className="px-4 py-2.5 font-semibold">Alasan Penolakan (reason)</th>
                <th className="px-4 py-2.5 font-semibold">Koordinat</th>
                <th className="px-4 py-2.5 font-semibold">Tipe Mentah</th>
                <th className="px-4 py-2.5 font-semibold">Ringkasan Payload</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.dead_letter_records.map((dlq, idx) => (
                <tr key={idx} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-2 font-mono font-semibold text-slate-900">
                    {dlq.source.toUpperCase()} ({dlq.format})
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 font-mono font-medium text-red-700">
                    {dlq.reason}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 font-mono text-slate-600 tabular-nums">
                    {dlq.lat}, {dlq.lon}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 font-mono text-slate-600">
                    {dlq.event_type_raw}
                  </td>
                  <td className="max-w-md truncate px-4 py-2 text-slate-800">{dlq.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
