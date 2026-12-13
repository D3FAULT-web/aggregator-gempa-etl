import { useEffect, useState } from 'react';
import { BookOpen, Code2, GitMerge, Languages, Map as MapIcon, Menu, Network, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import rawSnapshot from './data/etl_snapshot.json';
import type { EtlSnapshot } from './types/etl';
import { OverviewView } from './components/OverviewView';
import { EventsView } from './components/EventsView';
import { NlpDlqView } from './components/NlpDlqView';
import { TopologyBenchView } from './components/TopologyBenchView';
import { GUIDE_SECTIONS, GuideView, type TabKey } from './components/GuideView';

const snapshot = rawSnapshot as unknown as EtlSnapshot;

const longDate = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const [PERIOD_START, PERIOD_END] = snapshot.period.split(' s.d. ');

const NAV: Array<{ key: TabKey; label: string; icon: typeof BookOpen }> = [
  { key: 'guide', label: 'Alur sistem', icon: BookOpen },
  { key: 'overview', label: 'Peta & ringkasan', icon: MapIcon },
  { key: 'events', label: 'Kejadian & pencocokan', icon: GitMerge },
  { key: 'nlp', label: 'NLP & data ditolak', icon: Languages },
  { key: 'topology', label: 'Kanal & benchmark', icon: Network },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('guide');
  const [selectedEventId, setSelectedEventId] = useState<number | null>(null);
  const [open, setOpen] = useState(true); // desktop: lebar penuh atau ikon saja
  const [drawer, setDrawer] = useState(false); // layar kecil
  const [section, setSection] = useState<string>(GUIDE_SECTIONS[0][0]);

  // Scrollspy: bagian aktif = bagian terakhir yang judulnya sudah melewati 35% tinggi layar.
  useEffect(() => {
    if (activeTab !== 'guide') return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = window.innerHeight * 0.35;
      let current = GUIDE_SECTIONS[0][0];
      for (const [id] of GUIDE_SECTIONS) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) current = id;
      }
      // di dasar halaman, bagian terakhir dianggap aktif walau judulnya belum sampai garis
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
        current = GUIDE_SECTIONS[GUIDE_SECTIONS.length - 1][0];
      }
      setSection(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [activeTab]);

  const navigate = (tab: TabKey, eventId?: number) => {
    if (eventId !== undefined) setSelectedEventId(eventId);
    setActiveTab(tab);
    setDrawer(false);
    window.scrollTo({ top: 0 });
  };

  const goSection = (id: string) => {
    setDrawer(false);
    if (activeTab !== 'guide') {
      setActiveTab('guide');
      window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 50);
    } else {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const nav = (wide: boolean) => (
    <nav aria-label="Halaman" className="flex-1 space-y-1 overflow-y-auto p-3">
      {NAV.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.key;
        return (
          <div key={item.key}>
            <button
              type="button"
              title={wide ? undefined : item.label}
              onClick={() => navigate(item.key)}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium transition-colors ${
                active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              } ${wide ? '' : 'justify-center px-0'}`}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              {wide && <span className="truncate">{item.label}</span>}
            </button>
            {wide && item.key === 'guide' && active && (
              <div className="mb-2 ml-[21px] mt-1 space-y-0.5 border-l border-slate-200 pl-3">
                {GUIDE_SECTIONS.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => goSection(id)}
                    aria-current={section === id ? 'location' : undefined}
                    className={`relative block min-h-8 w-full rounded-lg px-2 text-left text-[13px] transition-colors ${
                      section === id
                        ? 'bg-accent-soft font-semibold text-accent before:absolute before:-left-[13px] before:top-1.5 before:bottom-1.5 before:w-0.5 before:rounded-full before:bg-accent'
                        : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );

  const info = (
    <div className="space-y-5 border-t border-slate-200 p-4">
      <section>
        <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">Data snapshot</h3>
        <dl className="mt-2 divide-y divide-slate-200 rounded-xl bg-slate-50 text-xs">
          <div className="px-3 py-2.5">
            <dt className="text-slate-500">Diekspor</dt>
            <dd className="mt-0.5 font-semibold text-slate-900">{longDate(snapshot.generated_at)}</dd>
          </div>
          <div className="px-3 py-2.5">
            <dt className="text-slate-500">Periode data</dt>
            <dd className="mt-0.5 whitespace-nowrap font-semibold text-slate-900">
              {longDate(PERIOD_START)} – {longDate(PERIOD_END)}
            </dd>
          </div>
        </dl>
      </section>

      <section>
        <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400">Proyek</h3>
        <p className="mt-2 text-[13px] font-semibold leading-snug text-slate-900">Kelompok 4 · Kelas 2026B</p>
        <p className="mt-0.5 text-xs leading-snug text-slate-500">Komputasi Berbasis Jaringan</p>
      </section>

      <a
        href="https://github.com/D3FAULT-web/aggregator-gempa-etl"
        target="_blank"
        rel="noreferrer"
        className="flex min-h-10 items-center justify-center gap-2 rounded-xl bg-slate-900 text-[13px] font-medium text-white hover:bg-slate-700"
      >
        <Code2 className="h-4 w-4" /> Source code here
      </a>
    </div>
  );

  const brand = (wide: boolean) => (
    <button type="button" onClick={() => navigate('guide')} className={`flex items-center gap-2.5 text-left ${wide ? '' : 'justify-center'}`}>
      <img src="/favicon.svg" alt="Seismara" className="h-8 w-8 shrink-0" />
      {wide && (
        <span>
          <span className="block text-[17px] font-semibold leading-none tracking-tight">Seismara</span>
          <span className="mt-1 block text-xs leading-tight text-slate-500">Tiga lembaga, satu catatan gempa</span>
        </span>
      )}
    </button>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Sidebar desktop */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-200 lg:flex ${
          open ? 'w-64' : 'w-[72px]'
        }`}
      >
        <div className={`flex items-center border-b border-slate-200 px-4 py-4 ${open ? 'justify-between' : 'justify-center'}`}>
          {brand(open)}
          {open && (
            <button type="button" onClick={() => setOpen(false)} aria-label="Ciutkan menu" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
              <PanelLeftClose className="h-[18px] w-[18px]" />
            </button>
          )}
        </div>
        {!open && (
          <button type="button" onClick={() => setOpen(true)} aria-label="Buka menu" title="Buka menu" className="mx-auto mt-3 rounded-lg p-2 text-slate-500 hover:bg-slate-100">
            <PanelLeftOpen className="h-[18px] w-[18px]" />
          </button>
        )}
        {nav(open)}
        {open && info}
      </aside>

      {/* Drawer layar kecil */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setDrawer(false)} />
          <aside className="relative flex h-full w-72 flex-col bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-4">
              {brand(true)}
              <button type="button" onClick={() => setDrawer(false)} aria-label="Tutup menu" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
                <X className="h-[18px] w-[18px]" />
              </button>
            </div>
            {nav(true)}
            {info}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur lg:hidden">
          <button type="button" onClick={() => setDrawer(true)} aria-label="Buka menu" className="rounded-lg border border-slate-200 p-2">
            <Menu className="h-[18px] w-[18px]" />
          </button>
          {brand(true)}
        </header>

        <main className="mx-auto w-full max-w-[1240px] flex-1 px-4 py-8 sm:px-8">
          {activeTab === 'guide' && <GuideView snapshot={snapshot} onNavigate={navigate} />}
          {activeTab === 'overview' && <OverviewView snapshot={snapshot} onInspectEvent={(id) => navigate('events', id)} />}
          {activeTab === 'events' && (
            <EventsView snapshot={snapshot} selectedEventId={selectedEventId} onSelectEvent={setSelectedEventId} />
          )}
          {activeTab === 'nlp' && <NlpDlqView snapshot={snapshot} />}
          {activeTab === 'topology' && <TopologyBenchView snapshot={snapshot} />}
        </main>

      </div>
    </div>
  );
}
