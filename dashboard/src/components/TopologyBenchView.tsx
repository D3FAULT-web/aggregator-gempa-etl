import type { EtlSnapshot } from '../types/etl';
import { Card, CardBody, CardHeader, Chip, Page, Pagination, Table, TD, TD_MONO, TD_R, TH, TH_R, num, usePaged } from './ui';

interface TopologyBenchViewProps {
  snapshot: EtlSnapshot;
}

export function TopologyBenchView({ snapshot }: TopologyBenchViewProps) {
  const s = snapshot.summary;
  const scale = snapshot.benchmarks.filter((b) => b.scenario_id === 1 || b.scenario_id === 2);
  const maxTp = Math.max(...scale.map((b) => b.avg_throughput_msg_s), 1);
  const bench = usePaged(snapshot.benchmarks, 8);

  const exchanges = [
    { name: 'kb.jobs', type: 'direct', key: 'bmkg · usgs · gdacs', queues: 'q.extract.bmkg, q.extract.usgs, q.extract.gdacs', load: 'job tiap 5 / 10 / 15 menit' },
    { name: 'kb.raw', type: 'topic', key: 'raw.<lembaga>.<format>', queues: 'q.transform (raw.#), q.archive (raw.#)', load: `${num(s.raw_total)} pesan × 2 antrean` },
    { name: 'kb.clean', type: 'topic', key: 'clean.<jenis>.<tingkat>', queues: 'q.load (clean.#), q.alert (clean.*.tinggi)', load: `${num(s.clean_reports_count)} bersih · ${num(s.alerts_count)} alert` },
    { name: 'kb.dlx', type: 'fanout', key: '(tanpa key)', queues: 'q.dead', load: `${num(s.dead_count)} ditolak` },
  ];

  return (
    <Page
      title="Kanal & benchmark"
      description="Bagaimana pesan dialirkan antar-tahap di RabbitMQ, dan seberapa cepat serta tahan pipeline ini dibanding versi sekuensial tanpa broker. Semua angka benchmark adalah hasil eksekusi nyata, rata-rata 3 kali ulang."
    >
      <Card>
        <CardHeader
          title="Topologi RabbitMQ"
          description={<>4 exchange dan 8 antrean, semuanya durable dengan ack manual dan prefetch 20. Kontraknya ada di <code>docs/MESSAGE_CONTRACT.md</code>.</>}
          actions={<><Chip>4 exchange</Chip><Chip>8 antrean</Chip></>}
        />
        <CardBody>
          <Table
            minWidth={860}
            head={
              <>
                <th className={TH}>Exchange</th>
                <th className={TH}>Tipe</th>
                <th className={TH}>Routing key</th>
                <th className={TH}>Antrean (binding)</th>
                <th className={TH_R}>Volume data</th>
              </>
            }
          >
            {exchanges.map((ex) => (
              <tr key={ex.name} className="hover:bg-slate-50">
                <td className={`${TD_MONO} font-semibold`}>{ex.name}</td>
                <td className={TD}><Chip>{ex.type}</Chip></td>
                <td className={`${TD_MONO} text-slate-600`}>{ex.key}</td>
                <td className={`${TD} font-mono text-[12px] text-slate-600`}>{ex.queues}</td>
                <td className={`${TD} whitespace-nowrap text-right`}>{ex.load}</td>
              </tr>
            ))}
          </Table>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Throughput: sekuensial vs RabbitMQ"
          description={`Beban burst ${num(s.raw_total)} pesan. Mesin uji: ${snapshot.environment.os}, ${snapshot.environment.cpu_count} CPU logis, Python ${snapshot.environment.python}.`}
          actions={<Chip>pesan per detik</Chip>}
        />
        <CardBody className="space-y-4">
          {scale.map((b) => {
            const seq = b.scenario_id === 1;
            return (
              <div key={`${b.scenario_id}-${b.parameter}`} className="grid grid-cols-1 items-center gap-2 md:grid-cols-[16rem_minmax(0,1fr)_6rem] md:gap-4">
                <div className="text-[14px] font-medium">{b.scenario_name}</div>
                <div className="h-8 overflow-hidden rounded-lg bg-slate-100">
                  <div
                    className={`h-full rounded-lg ${seq ? 'bg-slate-400' : 'bg-accent'}`}
                    style={{ width: `${Math.max(4, (b.avg_throughput_msg_s / maxTp) * 100)}%` }}
                  />
                </div>
                <div className="font-mono text-[14px] font-medium tabular-nums md:text-right">{num(b.avg_throughput_msg_s, 1)}</div>
              </div>
            );
          })}
          <p className="pt-2 text-[13px] text-slate-500">
            Abu-abu: satu proses tanpa broker. Oranye: RabbitMQ dengan jumlah pasangan worker Transform + Load berbeda.
          </p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Rekap 6 skenario"
          description={<>Sumber: <code>docs/charts/benchmark.csv</code>. Latensi p50/p95 hanya diukur pada skenario yang mencatat waktu per pesan.</>}
          actions={<Chip>{num(snapshot.benchmarks.length)} konfigurasi</Chip>}
        />
        <CardBody>
          <Table
            minWidth={840}
            head={
              <>
                <th className={TH}>Skenario</th>
                <th className={TH}>Parameter</th>
                <th className={TH_R}>Durasi</th>
                <th className={TH_R}>Throughput</th>
                <th className={TH_R}>Latensi</th>
                <th className={TH_R}>Hilang</th>
                <th className={TH}>Catatan</th>
              </>
            }
          >
            {bench.rows.map((b, i) => (
              <tr key={`${b.scenario_id}-${b.parameter}-${i}`} className="hover:bg-slate-50">
                <td className={`${TD} font-medium`}>
                  <span className="mr-2 font-mono text-xs text-slate-400">S{b.scenario_id}</span>
                  {b.scenario_name}
                </td>
                <td className={`${TD} font-mono text-[12px] text-slate-600`}>{b.parameter}</td>
                <td className={TD_R}>{b.avg_duration_s ? `${num(b.avg_duration_s, 2)} dtk` : '-'}</td>
                <td className={TD_R}>{b.avg_throughput_msg_s ? `${num(b.avg_throughput_msg_s, 1)}/dtk` : '-'}</td>
                <td className={TD_R}>
                  {b.p50_latency_ms || b.p95_latency_ms ? (
                    <>
                      <div>p50 {num(b.p50_latency_ms, 1)} ms</div>
                      <div className="text-slate-500">p95 {num(b.p95_latency_ms, 1)} ms</div>
                    </>
                  ) : <span className="font-sans text-slate-400">tidak diukur</span>}
                </td>
                <td className={`${TD_R} font-semibold text-emerald-700`}>{num(b.lost_messages)}</td>
                <td className={`${TD} min-w-[13rem] text-slate-600`}>{b.notes}</td>
              </tr>
            ))}
          </Table>
          <Pagination {...bench} unit="konfigurasi" />
        </CardBody>
      </Card>
    </Page>
  );
}
