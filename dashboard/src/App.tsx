import { useState } from 'react';
import { Activity, Check, Database, Download, GitBranch, Layers, Loader2, Menu, ShieldAlert, X } from 'lucide-react';
import rawSnapshot from './data/etl_snapshot.json';
import type { EtlSnapshot } from './types/etl';
import { downloadRepoZip, formatZipSizeLabel } from './utils/zipDownload';
import { OverviewView } from './components/OverviewView';
import { EventsView } from './components/EventsView';
import { NlpDlqView } from './components/NlpDlqView';
import { TopologyBenchView } from './components/TopologyBenchView';
import { DeployGuideView } from './components/DeployGuideView';

const snapshot = rawSnapshot as unknown as EtlSnapshot;

type TabKey = 'overview' | 'events' | 'nlp' | 'topology' | 'deploy';

const NAV_ITEMS: Array<{ key: TabKey; label: string; breadcrumb: string; icon: typeof Activity }> = [
  { key: 'overview', label: 'Ringkasan ETL', breadcrumb: 'Ringkasan Pipeline & Peta Episenter', icon: Activity },
  { key: 'events', label: 'Kejadian & Pencocokan', breadcrumb: 'Kejadian Terpadu & Entity Matching', icon: Database },
  { key: 'nlp', label: 'NLP & Antrean Mati', breadcrumb: 'Normalisasi Teks & q.dead (kb.dlx)', icon: ShieldAlert },
  { key: 'topology', label: 'Kanal & Benchmark', breadcrumb: 'Topologi RabbitMQ & 6 Skenario Uji', icon: Layers },
  { key: 'deploy', label: 'Vercel & Unduh ZIP', breadcrumb: 'Sinkronisasi Docker-Vercel & Paket Repo', icon: GitBranch },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [selectedEventId, setSelectedEventId] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [zipStatus, setZipStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [zipMessage, setZipMessage] = useState<string>('');

  const currentNav = NAV_ITEMS.find((n) => n.key === activeTab) ?? NAV_ITEMS[0];

  const handleInspectEvent = (eventId: number) => {
    setSelectedEventId(eventId);
    setActiveTab('events');
  };

  const handleDownloadZip = async () => {
    if (zipStatus === 'loading') return;
    setZipStatus('loading');
    setZipMessage('');
    try {
      const result = await downloadRepoZip();
      setZipStatus('done');
      setZipMessage(
        result.fallbackExternal
          ? 'Dialihkan ke GitHub ZIP'
          : `Terunduh (${formatZipSizeLabel(result.byteLength)})`
      );
      window.setTimeout(() => {
        setZipStatus('idle');
        setZipMessage('');
      }, 4500);
    } catch (err) {
      setZipStatus('error');
      setZipMessage(err instanceof Error ? err.message : 'Gagal mengunduh ZIP.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white lg:flex lg:flex-col lg:justify-between">
        <div>
          <div className="border-b border-slate-200 px-5 py-4">
            <div className="text-sm font-bold tracking-tight text-slate-900">Pusdalops Seismic ETL</div>
            <div className="mt-1 text-xs text-slate-500">BMKG · USGS · GDACS</div>
          </div>

          <nav className="p-3 space-y-1" aria-label="Navigasi utama">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-slate-200 p-4 text-[11px] text-slate-500 space-y-1">
          <div className="font-medium text-slate-700">Kelompok 4 · S2 Informatika</div>
          <div>Periode: {snapshot.period}</div>
          <div className="font-mono tabular-nums">Rekaman: {snapshot.summary.raw_total.toLocaleString('id-ID')}</div>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 flex w-64 flex-col bg-white border-r border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
              <span className="text-sm font-bold text-slate-900">Pusdalops Seismic ETL</span>
              <button
                type="button"
                aria-label="Tutup menu navigasi"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-md p-2 text-slate-600 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="p-3 space-y-1" aria-label="Navigasi seluler">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-left text-xs font-medium whitespace-nowrap ${
                      isActive ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Buka menu navigasi"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-xs text-slate-500">
                aggregator-gempa-etl / <span className="font-medium text-slate-800">{currentNav.breadcrumb}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={zipStatus === 'loading'}
            className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {zipStatus === 'loading' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : zipStatus === 'done' ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>
              {zipStatus === 'loading'
                ? 'Menyiapkan ZIP...'
                : zipStatus === 'done'
                ? zipMessage
                : 'Unduh Repo (.zip)'}
            </span>
          </button>
        </header>

        {zipStatus === 'error' && zipMessage && (
          <div className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800 sm:px-6 flex items-center justify-between gap-3">
            <span>Gagal mengunduh paket ZIP: {zipMessage}</span>
            <button
              type="button"
              onClick={() => setZipStatus('idle')}
              className="text-rose-700 hover:text-rose-900 font-medium shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        <main className="mx-auto w-full max-w-[1280px] flex-1 p-4 sm:p-6">
          {activeTab === 'overview' && (
            <OverviewView snapshot={snapshot} onInspectEvent={handleInspectEvent} />
          )}
          {activeTab === 'events' && (
            <EventsView
              snapshot={snapshot}
              selectedEventId={selectedEventId}
              onSelectEvent={setSelectedEventId}
            />
          )}
          {activeTab === 'nlp' && <NlpDlqView snapshot={snapshot} />}
          {activeTab === 'topology' && <TopologyBenchView snapshot={snapshot} />}
          {activeTab === 'deploy' && (
            <DeployGuideView
              snapshot={snapshot}
              onDownloadZip={handleDownloadZip}
              zipStatus={zipStatus}
              zipMessage={zipMessage}
            />
          )}
        </main>
      </div>
    </div>
  );
}
