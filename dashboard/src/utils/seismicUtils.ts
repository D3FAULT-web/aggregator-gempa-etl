import type { EventReport, MapPointTuple, SeverityLevel, UnifiedEvent } from '../types/etl';

export const INDONESIA_BBOX = {
  minLat: -11.5,
  maxLat: 6.5,
  minLon: 94.5,
  maxLon: 141.5,
} as const;

export function inIndonesiaBbox(lat: number, lon: number): boolean {
  return (
    lat >= INDONESIA_BBOX.minLat &&
    lat <= INDONESIA_BBOX.maxLat &&
    lon >= INDONESIA_BBOX.minLon &&
    lon <= INDONESIA_BBOX.maxLon
  );
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371.0;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const p1 = toRad(lat1);
  const p2 = toRad(lat2);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function computeMatchMetrics(a: EventReport, b: EventReport): {
  dtSec: number;
  distKm: number;
  dMag: number;
  score: number;
  withinThreshold: boolean;
} {
  const t1 = Date.parse(a.event_time);
  const t2 = Date.parse(b.event_time);
  const dtSec = Math.abs(t1 - t2) / 1000;
  const distKm = haversineKm(a.lat, a.lon, b.lat, b.lon);
  const dMag = Math.abs((a.magnitude ?? 0) - (b.magnitude ?? 0));
  const score = dtSec / 120 + distKm / 150;
  const withinThreshold = a.source !== b.source && dtSec <= 120 && distKm <= 150 && dMag <= 0.8;
  return {
    dtSec: Number(dtSec.toFixed(1)),
    distKm: Number(distKm.toFixed(2)),
    dMag: Number(dMag.toFixed(2)),
    score: Number(score.toFixed(3)),
    withinThreshold,
  };
}

export function projectToMapSvg(
  lat: number,
  lon: number,
  width: number,
  height: number,
  pad = 24
): { x: number; y: number } {
  const xRatio = (lon - INDONESIA_BBOX.minLon) / (INDONESIA_BBOX.maxLon - INDONESIA_BBOX.minLon);
  const yRatio = (INDONESIA_BBOX.maxLat - lat) / (INDONESIA_BBOX.maxLat - INDONESIA_BBOX.minLat);
  return {
    x: Number((pad + xRatio * (width - pad * 2)).toFixed(1)),
    y: Number((pad + yRatio * (height - pad * 2)).toFixed(1)),
  };
}

export interface EventFilterState {
  search: string;
  severity: 'all' | SeverityLevel;
  sourceMode: 'all' | 'multi' | 'three';
  eventType: 'all' | string;
}

export function filterUnifiedEvents(events: UnifiedEvent[], filters: EventFilterState): UnifiedEvent[] {
  const q = filters.search.trim().toLowerCase();
  return events.filter((ev) => {
    if (filters.severity !== 'all' && ev.severity !== filters.severity) return false;
    if (filters.sourceMode === 'multi' && ev.source_count < 2) return false;
    if (filters.sourceMode === 'three' && ev.source_count < 3) return false;
    if (filters.eventType !== 'all' && ev.event_type !== filters.eventType) return false;
    if (q) {
      const matchRegion = ev.region.toLowerCase().includes(q);
      const matchId = String(ev.event_id).includes(q);
      const matchReport = ev.reports.some((r) => r.source_id.toLowerCase().includes(q));
      if (!matchRegion && !matchId && !matchReport) return false;
    }
    return true;
  });
}

export function filterMapPoints(
  points: MapPointTuple[],
  severity: 'all' | SeverityLevel,
  multiOnly: boolean
): MapPointTuple[] {
  const sevCode = severity === 'rendah' ? 0 : severity === 'sedang' ? 1 : severity === 'tinggi' ? 2 : -1;
  return points.filter((pt) => {
    if (sevCode !== -1 && pt[3] !== sevCode) return false;
    if (multiOnly && pt[4] < 2) return false;
    return true;
  });
}

export function formatUtcTimestamp(iso: string): string {
  return iso.replace('T', ' ').replace('Z', ' UTC');
}

export function formatPct(numerator: number, denominator: number): string {
  if (!denominator) return '0.0%';
  return `${((numerator / denominator) * 100).toFixed(1)}%`;
}
