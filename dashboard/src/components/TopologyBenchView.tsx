import type { EtlSnapshot } from '../types/etl';

interface TopologyBenchViewProps {
  snapshot: EtlSnapshot;
}

export function TopologyBenchView({ snapshot }: TopologyBenchViewProps) {
  const scaleBench = snapshot.benchmarks.filter((b) => b.scenario_id === 1 || b.scenario_id === 2);
  const maxTp = Math.max(...scaleBench.map((b) => b.avg_throughput_msg_s), 1);

  const exchanges = [
    {
      name: 'kb.jobs',
      type: 'direct',
      routing: 'bmkg | usgs | gdacs',
      queues: 'q.extract.bmkg (bmkg), q.extract.usgs (usgs), q.extract.gdacs (gdacs)',
      volume: 'Job berkala 5m / 10m / 15m',
    },
    {
      name: 'kb.raw',
      type: 'topic',
      routing: 'raw.<sumber>.<format>',
      queues: 'q.transform (raw.#), q.archive (raw.#)',
      volume: `${snapshot.summary.raw_total.toLocaleString('id-ID')} pesan x 2 konsumen`,
    },
    {
      name: 'kb.clean',
      type: 'topic',
      routing: 'clean.<jenis>.<tingkat>',
      queues: 'q.load (clean.#), q.alert (clean.*.tinggi)',
      volume: `${snapshot.summary.clean_reports_count.toLocaleString('id-ID')} clean · ${snapshot.summary.alerts_count} alert`,
    },
    {
      name: 'kb.dlx',
      type: 'fanout',
      routing: '"" (string kosong)',
      queues: 'q.dead',
      volume: `${snapshot.summary.dead_count} pesan ditolak`,
    },
  ];

  return (
    <div className="space-y-6">
      {/* RabbitMQ Exchange & Queue Topology */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Topologi Kanal RabbitMQ (4 Exchange · 8 Queue · Durable + Manual Ack + Prefetch 20)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Mengacu kontrak <code className="text-slate-700">docs/MESSAGE_CONTRACT.md</code> &amp; <code className="text-slate-700">src/common/rabbitmq.py</code>
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-2.5 font-semibold">Exchange</th>
                <th className="px-4 py-2.5 font-semibold">Tipe</th>
                <th className="px-4 py-2.5 font-semibold">Pola Routing Key</th>
                <th className="px-4 py-2.5 font-semibold">Queue &amp; Binding Key</th>
                <th className="px-4 py-2.5 font-semibold">Volume Dataset</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {exchanges.map((ex) => (
                <tr key={ex.name} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-slate-900">{ex.name}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700">{ex.type}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-700">{ex.routing}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-600">{ex.queues}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-900 tabular-nums">{ex.volume}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Throughput Comparison Chart */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-1 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Benchmark Penskalaan Worker (Skenario 1 vs Skenario 2 · 3 Kali Pengulangan)
            </h2>
            <p className="text-xs text-slate-500">
              Mesin uji: {snapshot.environment.os} · {snapshot.environment.cpu_count} vCPU · Python {snapshot.environment.python}
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {scaleBench.map((b) => {
            const widthPct = Math.max(8, Math.round((b.avg_throughput_msg_s / maxTp) * 100));
            return (
              <div key={`${b.scenario_id}-${b.parameter}`} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
                <div className="text-xs font-medium text-slate-700 sm:col-span-4">{b.scenario_name}</div>
                <div className="sm:col-span-6">
                  <div className="h-6 w-full overflow-hidden rounded bg-slate-100">
                    <div
                      className="h-full rounded bg-slate-900 transition-all"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
                <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums sm:col-span-2 sm:text-right">
                  {b.avg_throughput_msg_s.toLocaleString('id-ID')} msg/s
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Complete 6-Scenario Benchmark Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900">
            Rekapitulasi 6 Skenario Benchmark &amp; Ketahanan (<code className="text-slate-700">docs/charts/benchmark.csv</code>)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-2.5 font-semibold">Skenario</th>
                <th className="px-4 py-2.5 font-semibold">Parameter</th>
                <th className="px-4 py-2.5 font-semibold text-right">Durasi (s)</th>
                <th className="px-4 py-2.5 font-semibold text-right">Throughput</th>
                <th className="px-4 py-2.5 font-semibold text-right">p50 / p95 (ms)</th>
                <th className="px-4 py-2.5 font-semibold text-right">Hilang</th>
                <th className="px-4 py-2.5 font-semibold">Kesimpulan &amp; Penyebab</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.benchmarks.map((b, idx) => (
                <tr key={idx} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-900">{b.scenario_name}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-600">{b.parameter}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">{b.avg_duration_s}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">{b.avg_throughput_msg_s} msg/s</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                    {b.p50_latency_ms || b.p95_latency_ms ? `${b.p50_latency_ms} / ${b.p95_latency_ms}` : 'tidak diukur'}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                    {b.lost_messages}
                  </td>
                  <td className="max-w-sm px-4 py-2.5 text-slate-600">{b.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
