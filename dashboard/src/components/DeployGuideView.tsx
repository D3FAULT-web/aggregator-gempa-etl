import { Check, Download, Loader2 } from 'lucide-react';
import type { EtlSnapshot } from '../types/etl';

interface DeployGuideViewProps {
  snapshot: EtlSnapshot;
  onDownloadZip: () => void;
  zipStatus: 'idle' | 'loading' | 'done' | 'error';
  zipMessage: string;
}

const DELIVERABLES = [
  { id: 'G1', label: 'Dataset nyata 2 tahun (1 Des 2024 - 30 Nov 2026)', status: 'Selesai (2.084 BMKG, 5.073 USGS, 419 GDACS)' },
  { id: 'G2', label: 'Scheduler 5/10/15 mnt & Replay burst/steady', status: 'Selesai (src/scheduler.py, src/replay.py)' },
  { id: 'G3', label: '4 Parser Multiformat (JSON, CSV, XML, GeoJSON)', status: 'Selesai (src/extract_worker.py)' },
  { id: 'G4', label: 'Transform 12 field, NLP dua bahasa & q.dead', status: 'Selesai (src/transform_worker.py)' },
  { id: 'G5', label: 'Load idempoten, advisory lock & matching 50 sampel', status: 'Selesai (src/load_worker.py, presisi 100%)' },
  { id: 'G6', label: '4 Exchange, 8 Queue & wildcard clean.*.tinggi', status: 'Selesai (src/common/rabbitmq.py, alert_worker.py)' },
  { id: 'G7', label: 'Benchmark 6 skenario & grafik docs/charts/', status: 'Selesai (src/bench.py, benchmark.csv, 5 PNG)' },
  { id: 'G9', label: '6 Jupyter Notebook (.ipynb) dengan %%writefile', status: 'Selesai (notebooks/00..05.ipynb)' },
];

export function DeployGuideView({
  snapshot,
  onDownloadZip,
  zipStatus,
  zipMessage,
}: DeployGuideViewProps) {
  return (
    <div className="space-y-6">
      {/* Architecture Answer: Docker Local + Vercel Cloud */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="max-w-3xl space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              Arsitektur Hybrid: Docker RabbitMQ Tetap di Lokal + Dashboard Online di Vercel
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">
              Vercel berjalan di cloud sehingga tidak dapat terhubung langsung ke port lokal <code className="text-slate-800">localhost:5672</code> (RabbitMQ) atau <code className="text-slate-800">localhost:5432</code> (PostgreSQL). Dengan pemisahan folder <code className="text-slate-800">dashboard/</code>, Docker Compose tetap berjalan penuh di laptop untuk demo RabbitMQ UI dan PostgreSQL, sementara dashboard Vercel menampilkan snapshot JSON nyata hasil eksekusi pipeline.
            </p>
          </div>
          <button
            type="button"
            onClick={onDownloadZip}
            disabled={zipStatus === 'loading'}
            className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {zipStatus === 'loading' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : zipStatus === 'done' ? (
              <Check className="h-4 w-4 text-emerald-400" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>
              {zipStatus === 'loading'
                ? 'Menyiapkan ZIP...'
                : zipStatus === 'done'
                ? `ZIP ${zipMessage}`
                : 'Unduh ZIP Repositori Lengkap'}
            </span>
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 divide-y divide-slate-200 border-t border-slate-200 pt-5 md:grid-cols-3 md:divide-y-0 md:divide-x">
          <div className="py-3 md:py-0 md:pr-5">
            <div className="text-xs font-semibold text-slate-900">1. Jalankan Pipeline Docker Lokal</div>
            <pre className="mt-2 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-slate-700">
{`cp .env.example .env
docker compose up -d --build
RABBITMQ_HOST=localhost \\
  python -m src.replay --mode burst`}
            </pre>
          </div>

          <div className="py-3 md:py-0 md:px-5">
            <div className="text-xs font-semibold text-slate-900">2. Sinkronisasi Snapshot ke Dashboard</div>
            <pre className="mt-2 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-slate-700">
{`POSTGRES_HOST=localhost \\
  python scripts/export_snapshot.py
git add . && git commit -m "feat: prd v2"
git push origin main`}
            </pre>
          </div>

          <div className="py-3 md:py-0 md:pl-5">
            <div className="text-xs font-semibold text-slate-900">3. Deploy Folder dashboard/ ke Vercel</div>
            <pre className="mt-2 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-slate-700">
{`Import: D3FAULT-web/aggregator-gempa-etl
Root Directory : dashboard
Framework      : Vite
Build Command  : npm run build`}
            </pre>
          </div>
        </div>
      </section>

      {/* PRD v2 Goals Checklist */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900">
            Status Kelengkapan Repositori Mengacu PRD v2 (Snapshot {snapshot.generated_at})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-2.5 font-semibold">Goal</th>
                <th className="px-4 py-2.5 font-semibold">Cakupan PRD v2</th>
                <th className="px-4 py-2.5 font-semibold">Bukti Berkas di ZIP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {DELIVERABLES.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-slate-900">{d.id}</td>
                  <td className="px-4 py-2.5 text-slate-800">{d.label}</td>
                  <td className="px-4 py-2.5 font-mono text-emerald-700">{d.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
