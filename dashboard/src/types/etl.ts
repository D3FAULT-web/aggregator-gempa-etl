export type SeverityLevel = 'rendah' | 'sedang' | 'tinggi';

export interface EventReport {
  source: 'bmkg' | 'usgs' | 'gdacs';
  source_id: string;
  event_time: string;
  lat: number;
  lon: number;
  depth_km: number | null;
  magnitude: number | null;
  region: string;
  mmi_max: number | null;
}

export interface UnifiedEvent {
  event_id: number;
  event_time: string;
  event_type: string;
  lat: number;
  lon: number;
  depth_km: number;
  magnitude: number;
  region: string;
  mmi_max: number | null;
  tsunami: boolean;
  severity: SeverityLevel;
  source_count: number;
  sources: Array<'bmkg' | 'usgs' | 'gdacs'>;
  reports: EventReport[];
}

export interface AlertRow {
  alert_id: number;
  source: string;
  source_id: string;
  event_time: string;
  magnitude: number | null;
  region: string;
  severity: string;
}

export interface MonthlySummary {
  month: string;
  total_events: number;
  max_magnitude: number;
  multi_source_confirmed: number;
  tinggi: number;
  sedang: number;
  rendah: number;
}

export interface NlpExample {
  source: string;
  source_id: string;
  raw_location: string;
  raw_felt: string;
  clean_region: string;
  mmi_max: number | null;
}

export interface DeadLetterRecord {
  rejected_stage: string;
  reason: string;
  source: string;
  format: string;
  summary: string;
  lat: string | number | null;
  lon: string | number | null;
  event_type_raw: string;
}

export interface MatchSample50 {
  event_id: number;
  pair: string;
  dt_sec: number;
  dist_km: number;
  dmag: number;
  score: number;
  region: string;
  verified: boolean;
}

export interface BenchmarkRow {
  scenario_id: number;
  scenario_name: string;
  parameter: string;
  trials: number;
  avg_duration_s: number;
  avg_throughput_msg_s: number;
  p50_latency_ms: number;
  p95_latency_ms: number;
  max_queue_depth: number;
  lost_messages: number;
  notes: string;
}

// Compact tuple: [lat, lon, mag, sevCode(0=rendah,1=sedang,2=tinggi), sourceCount, eventType]
// [lat, lon, magnitudo, tingkat 0-2, jumlah lembaga, jenis, event_id, waktu UTC, wilayah]
export type MapPointTuple = [number, number, number, number, number, string, number, string, string];

export interface EtlSnapshot {
  generated_at: string;
  period: string;
  bbox: { min_lat: number; max_lat: number; min_lon: number; max_lon: number };
  environment: { os: string; cpu_count: number; python: string; mode: string };
  summary: {
    raw_total: number;
    raw_by_source: { bmkg: number; usgs: number; gdacs: number };
    bmkg_live_sample_count: number;
    gdacs_xml_sample_count: number;
    archive_count: number;
    dead_count: number;
    dead_by_reason: Record<string, number>;
    clean_reports_count: number;
    clean_by_source: { bmkg: number; usgs: number; gdacs: number };
    events_count: number;
    events_by_type: Record<string, number>;
    events_by_severity: Record<string, number>;
    multi_source_confirmed_count: number;
    two_source_count: number;
    three_source_count: number;
    alerts_count: number;
  };
  nlp: {
    stats: {
      bmkg_total: number;
      bmkg_wilayah_parsed: number;
      bmkg_dirasakan_parsed: number;
      usgs_total: number;
      usgs_place_parsed: number;
      gdacs_total: number;
      gdacs_text_parsed: number;
    };
    examples: NlpExample[];
  };
  dead_letter_records: DeadLetterRecord[];
  monthly_summary: MonthlySummary[];
  events: UnifiedEvent[];
  map_points: MapPointTuple[];
  alerts: AlertRow[];
  matching_eval_50: {
    sample_size: number;
    precision_pct: number;
    avg_dt_sec: number;
    avg_dist_km: number;
    avg_dmag: number;
    samples: MatchSample50[];
  };
  benchmarks: BenchmarkRow[];
  trace: TraceEvent | null;
}

export interface TraceReport {
  source: 'bmkg' | 'usgs' | 'gdacs';
  format: string;
  raw_routing_key: string;
  clean_routing_key: string;
  raw: Record<string, string | number | boolean | null>;
  clean: EventReport & { event_type: string; tsunami: boolean; severity: SeverityLevel };
}

export interface TraceEvent {
  event_id: number;
  reports: TraceReport[];
  pairs: Array<{ pair: string; dt_sec: number; dist_km: number; dmag: number; score: number }>;
}
