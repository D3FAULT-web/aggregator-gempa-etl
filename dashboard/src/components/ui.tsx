import { useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/*
 * Satu sumber gaya untuk semua halaman. Aturan jarak:
 * antar-kartu 24px (space-y-6 / gap-6), padding kartu 24-32px, judul ke isi 24px (mt-6),
 * sel tabel 16x12px, antar-kontrol 8px.
 */

export const num = (n: number | null | undefined, d = 0) =>
  n === null || n === undefined || Number.isNaN(n)
    ? '-'
    : n.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });

export const pct = (a: number, b: number, d = 1) => (b ? `${num((100 * a) / b, d)}%` : '-');

export function Page({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="space-y-6">
      <header className="px-1">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-slate-600">{description}</p>
      </header>
      {children}
    </div>
  );
}

export function Card({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`scroll-mt-6 rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 ${className}`}>
      {children}
    </section>
  );
}

export function CardHeader({
  eyebrow, title, description, actions,
}: { eyebrow?: string; title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  // judul diberi basis lebar: bila tidak muat, chip turun ke baris bawah, bukan memeras judul
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 max-w-3xl grow basis-[28rem]">
        {eyebrow && <div className="mb-1 text-sm font-semibold text-accent">{eyebrow}</div>}
        <h2 className="text-xl font-semibold leading-snug tracking-tight">{title}</h2>
        {description && <p className="mt-2 text-[14px] leading-relaxed text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Isi kartu selalu berjarak 24px dari judulnya. */
export function CardBody({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`mt-6 ${className}`}>{children}</div>;
}

export function Chip({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'accent' }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${
        tone === 'accent' ? 'bg-accent-soft text-accent' : 'bg-slate-100 text-slate-700'
      }`}
    >
      {children}
    </span>
  );
}

export function Stat({ label, value, sub, hi, tone }: { label: string; value: ReactNode; sub?: ReactNode; hi?: boolean; tone?: 'danger' }) {
  return (
    <div className={`rounded-2xl p-5 ${hi ? 'bg-accent text-white' : 'border border-slate-200 bg-white'}`}>
      <div className={`text-sm ${hi ? 'text-white/85' : 'text-slate-500'}`}>{label}</div>
      <div className={`mt-2 font-mono text-3xl font-medium tabular-nums ${tone === 'danger' ? 'text-red-700' : ''}`}>{value}</div>
      {sub && <div className={`mt-2 text-[13px] leading-snug ${hi ? 'text-white/85' : 'text-slate-500'}`}>{sub}</div>}
    </div>
  );
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
}

/* ---------- tabel ---------- */

export const TH = 'whitespace-nowrap bg-slate-50 px-4 py-3 text-left text-xs font-medium text-slate-500';
export const TH_R = `${TH} text-right`;
export const TD = 'px-4 py-3 align-top';
export const TD_R = `${TD} whitespace-nowrap text-right font-mono tabular-nums`;
export const TD_MONO = `${TD} whitespace-nowrap font-mono tabular-nums`;

export function Table({ head, children, minWidth = 720 }: { head: ReactNode; children: ReactNode; minWidth?: number }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200">
      <table className="w-full border-collapse text-[13px]" style={{ minWidth }}>
        <thead className="border-b border-slate-200">
          <tr>{head}</tr>
        </thead>
        <tbody className="divide-y divide-slate-200">{children}</tbody>
      </table>
    </div>
  );
}

export function EmptyRow({ cols, children }: { cols: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className="px-4 py-10 text-center text-slate-500">{children}</td>
    </tr>
  );
}

/* ---------- paginasi ---------- */

export function usePaged<T>(items: T[], pageSize: number) {
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, pageCount - 1); // filter yang mempersempit data tidak meninggalkan halaman kosong
  return {
    rows: items.slice(current * pageSize, (current + 1) * pageSize),
    page: current,
    pageCount,
    setPage,
    total: items.length,
    pageSize,
  };
}

function pageList(page: number, count: number): Array<number | '…'> {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i);
  const set = new Set([0, count - 1, page - 1, page, page + 1].filter((p) => p >= 0 && p < count));
  const sorted = [...set].sort((a, b) => a - b);
  const out: Array<number | '…'> = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push('…');
    out.push(p);
  });
  return out;
}

export function Pagination({
  page, pageCount, setPage, total, pageSize, unit = 'baris',
}: { page: number; pageCount: number; setPage: (p: number) => void; total: number; pageSize: number; unit?: string }) {
  const from = total ? page * pageSize + 1 : 0;
  const to = Math.min(total, (page + 1) * pageSize);
  const btn = 'inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-2.5 text-[13px] font-medium transition-colors';
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <div className="text-[13px] text-slate-500">
        Menampilkan <span className="font-medium text-slate-900">{num(from)}–{num(to)}</span> dari {num(total)} {unit}
      </div>
      {pageCount > 1 && (
        <nav aria-label="Halaman tabel" className="flex flex-wrap items-center gap-1 sm:gap-2">
          <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Halaman sebelumnya"
            className={`${btn} border-slate-200 text-slate-700 hover:border-slate-900 disabled:opacity-40 disabled:hover:border-slate-200`}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          {pageList(page, pageCount).map((p, i) =>
            p === '…' ? (
              <span key={`gap-${i}`} className="px-1 text-slate-400">…</span>
            ) : (
              <button key={p} type="button" onClick={() => setPage(p)} aria-current={p === page ? 'page' : undefined}
                className={`${btn} ${p === page ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 text-slate-700 hover:border-slate-900'}`}>
                {p + 1}
              </button>
            )
          )}
          <button type="button" disabled={page >= pageCount - 1} onClick={() => setPage(page + 1)} aria-label="Halaman berikutnya"
            className={`${btn} border-slate-200 text-slate-700 hover:border-slate-900 disabled:opacity-40 disabled:hover:border-slate-200`}>
            <ChevronRight className="h-4 w-4" />
          </button>
        </nav>
      )}
    </div>
  );
}

/* ---------- kontrol ---------- */

export const SELECT =
  'h-10 rounded-xl border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 focus:border-slate-900 focus:outline-none';

export function Segmented<T extends string>({
  value, options, onChange, label,
}: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex h-10 items-center gap-1 rounded-xl bg-slate-100 p-1">
      {options.map(([v, text]) => (
        <button key={v} type="button" onClick={() => onChange(v)} aria-pressed={value === v}
          className={`h-8 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium transition-colors ${
            value === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={pressed}
      className={`h-10 whitespace-nowrap rounded-xl border px-3.5 text-[13px] font-medium transition-colors ${
        pressed ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-900'
      }`}>
      {children}
    </button>
  );
}

export function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className="inline-flex h-10 items-center gap-1 rounded-full border border-slate-300 px-4 text-[13px] font-medium hover:border-slate-900">
      {children} <span aria-hidden="true">→</span>
    </button>
  );
}

export const SEV_BADGE: Record<string, string> = {
  tinggi: 'bg-red-50 text-red-700',
  sedang: 'bg-amber-50 text-amber-800',
  rendah: 'bg-emerald-50 text-emerald-700',
};

export function SevBadge({ sev }: { sev: string }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${SEV_BADGE[sev] ?? 'bg-slate-100 text-slate-700'}`}>
      {sev}
    </span>
  );
}
