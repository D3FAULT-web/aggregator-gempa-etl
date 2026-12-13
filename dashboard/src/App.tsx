import { useState } from 'react';
import rawSnapshot from './data/etl_snapshot.json';
import type { EtlSnapshot } from './types/etl';
import { OverviewView } from './components/OverviewView';
import { EventsView } from './components/EventsView';
import { NlpDlqView } from './components/NlpDlqView';
import { TopologyBenchView } from './components/TopologyBenchView';
import { GuideView, type TabKey } from './components/GuideView';

const snapshot = rawSnapshot as unknown as EtlSnapshot;

const NAV: Array<{ key: TabKey; label: string }> = [
  { key: 'guide', label: 'Alur sistem' },
  { key: 'overview', label: 'Peta & ringkasan' },
  { key: 'events', label: 'Kejadian & pencocokan' },
  { key: 'nlp', label: 'NLP & data ditolak' },
  { key: 'topology', label: 'Kanal & benchmark' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('guide');
  const [selectedEventId, setSelectedEventId] = useState<number | null>(null);

  const navigate = (tab: TabKey, eventId?: number) => {
    if (eventId !== undefined) setSelectedEventId(eventId);
    setActiveTab(tab);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-2 px-4 py-3 sm:px-6 md:flex-row md:items-center md:justify-between">
          <button type="button" onClick={() => navigate('guide')} className="flex items-center gap-2.5 text-left">
            <img src="/favicon.svg" alt="" className="h-8 w-8" />
            <span>
              <span className="block text-[17px] font-semibold leading-none tracking-tight">Lindu</span>
              <span className="mt-1 block text-xs leading-none text-slate-500">Tiga lembaga, satu catatan gempa</span>
            </span>
          </button>
          <nav aria-label="Halaman" className="-mx-4 flex gap-1 overflow-x-auto px-4 md:mx-0 md:px-0">
            {NAV.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => navigate(item.key)}
                  aria-current={active ? 'page' : undefined}
                  className={`min-h-10 whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors ${
                    active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1240px] px-4 py-8 sm:px-6">
        {activeTab === 'guide' && <GuideView snapshot={snapshot} onNavigate={navigate} />}
        {activeTab === 'overview' && <OverviewView snapshot={snapshot} onInspectEvent={(id) => navigate('events', id)} />}
        {activeTab === 'events' && (
          <EventsView snapshot={snapshot} selectedEventId={selectedEventId} onSelectEvent={setSelectedEventId} />
        )}
        {activeTab === 'nlp' && <NlpDlqView snapshot={snapshot} />}
        {activeTab === 'topology' && <TopologyBenchView snapshot={snapshot} />}
      </main>

      <footer className="border-t border-slate-200">
        <div className="mx-auto max-w-[1240px] px-4 py-6 text-xs text-slate-500 sm:px-6">
          Lindu · Kelompok 4, UAS Komputasi Berbasis Jaringan, S2 Informatika Unesa · Data: snapshot eksekusi lokal Docker, diekspor {snapshot.generated_at.slice(0, 10)}. Kode:{' '}
          <a className="underline underline-offset-2 hover:text-slate-900" href="https://github.com/D3FAULT-web/aggregator-gempa-etl">
            github.com/D3FAULT-web/aggregator-gempa-etl
          </a>
        </div>
      </footer>
    </div>
  );
}
