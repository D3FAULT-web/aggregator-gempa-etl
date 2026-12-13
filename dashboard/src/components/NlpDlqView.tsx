import type { EtlSnapshot } from '../types/etl';
import { Card, CardBody, CardHeader, Chip, Page, Pagination, Stat, StatGrid, Table, TD, TD_MONO, TD_R, TH, TH_R, num, pct, usePaged } from './ui';

interface NlpDlqViewProps {
  snapshot: EtlSnapshot;
}

const NAME: Record<string, string> = { bmkg: 'BMKG', usgs: 'USGS', gdacs: 'GDACS' };

export function NlpDlqView({ snapshot }: NlpDlqViewProps) {
  const { stats, examples } = snapshot.nlp;
  const s = snapshot.summary;
  const ex = usePaged(examples, 8);
  const dead = usePaged(snapshot.dead_letter_records, 8);

  return (
    <Page
      title="NLP & data ditolak"
      description="Teks lokasi dari tiga lembaga ditulis bebas dan dalam dua bahasa. Halaman ini menunjukkan seberapa banyak yang berhasil diurai menjadi struktur, contoh sebelum dan sesudahnya, serta data yang ditolak beserta alasannya."
    >
      <StatGrid>
        <Stat label="Wilayah BMKG terurai" value={pct(stats.bmkg_wilayah_parsed, stats.bmkg_total)} sub={`${num(stats.bmkg_wilayah_parsed)} dari ${num(stats.bmkg_total)} rekaman`} />
        <Stat label="Skala MMI dari teks Dirasakan" value={pct(stats.bmkg_dirasakan_parsed, stats.bmkg_total)} sub={`${num(stats.bmkg_dirasakan_parsed)} dari ${num(stats.bmkg_total)} rekaman`} />
        <Stat label="Place USGS diterjemahkan" value={pct(stats.usgs_place_parsed, stats.usgs_total)} sub={`${num(stats.usgs_place_parsed)} dari ${num(stats.usgs_total)} rekaman`} />
        <Stat
          label="Ditolak ke q.dead"
          value={num(s.dead_count)}
          tone="danger"
          sub={Object.entries(s.dead_by_reason).map(([k, v]) => `${k} ${num(v)}`).join(' · ')}
        />
      </StatGrid>

      <Card>
        <CardHeader
          title="Sebelum dan sesudah Transform"
          description="Teks asli dari lembaga di kiri, hasil terstruktur di kanan. Penyebut persentase di atas mencakup rekaman yang ditolak, jadi rekaman yang lolos terurai seluruhnya."
          actions={<Chip>{num(examples.length)} contoh</Chip>}
        />
        <CardBody>
          <Table
            minWidth={860}
            head={
              <>
                <th className={TH}>Lembaga</th>
                <th className={TH}>Teks lokasi asli</th>
                <th className={TH}>Teks dirasakan / level</th>
                <th className={TH}>Hasil (region)</th>
                <th className={TH_R}>MMI</th>
              </>
            }
          >
            {ex.rows.map((e) => (
              <tr key={`${e.source}-${e.source_id}`} className="hover:bg-slate-50">
                <td className={`${TD} whitespace-nowrap font-semibold`}>{NAME[e.source] ?? e.source}</td>
                <td className={`${TD} font-mono text-[12px] text-slate-600`}>{e.raw_location}</td>
                <td className={`${TD} font-mono text-[12px] text-slate-600`}>{e.raw_felt || '-'}</td>
                <td className={`${TD} font-medium`}>{e.clean_region}</td>
                <td className={TD_R}>{e.mmi_max ?? '-'}</td>
              </tr>
            ))}
          </Table>
          <Pagination {...ex} unit="contoh" />
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Data yang ditolak (q.dead)"
          description={<>Dikirim lewat exchange fanout <code>kb.dlx</code> beserta alasannya. Payload aslinya tetap tersimpan di <code>raw_archive</code> sebagai jejak audit.</>}
          actions={<Chip>{num(snapshot.dead_letter_records.length)} rekaman</Chip>}
        />
        <CardBody>
          <Table
            minWidth={860}
            head={
              <>
                <th className={TH}>Lembaga</th>
                <th className={TH}>Alasan</th>
                <th className={TH}>Koordinat</th>
                <th className={TH}>Jenis asli</th>
                <th className={TH}>Ringkasan payload</th>
              </>
            }
          >
            {dead.rows.map((d, i) => (
              <tr key={`${d.source}-${i}-${d.summary}`} className="hover:bg-slate-50">
                <td className={`${TD} whitespace-nowrap font-semibold`}>
                  {NAME[d.source] ?? d.source} <span className="font-normal text-slate-500">· {d.format.toUpperCase()}</span>
                </td>
                <td className={`${TD_MONO} font-medium text-red-700`}>{d.reason}</td>
                <td className={`${TD_MONO} text-slate-600`}>{d.lat ?? '-'}, {d.lon ?? '-'}</td>
                <td className={`${TD_MONO} text-slate-600`}>{d.event_type_raw}</td>
                <td className={TD}>{d.summary}</td>
              </tr>
            ))}
          </Table>
          <Pagination {...dead} unit="rekaman" />
        </CardBody>
      </Card>
    </Page>
  );
}
