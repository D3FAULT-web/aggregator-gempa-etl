export const ZIP_FILENAME = 'aggregator-gempa-etl-complete.zip';

export const ZIP_CANDIDATE_URLS = [
  '/aggregator-gempa-etl-complete.zip',
  '/repo-bundle.bin',
] as const;

export function hasPkHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

export function findEocdOffset(bytes: Uint8Array): number {
  if (bytes.length < 22) {
    return -1;
  }
  const minOffset = Math.max(0, bytes.length - 65_557);
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}

export function isValidZipBuffer(bytes: Uint8Array, minBytes = 1024): boolean {
  if (bytes.length < minBytes) {
    return false;
  }
  return hasPkHeader(bytes) && findEocdOffset(bytes) > 0;
}

export function formatZipSizeLabel(byteLength: number): string {
  const mb = byteLength / (1024 * 1024);
  return `${mb.toFixed(2)} MB`;
}

export const GITHUB_ARCHIVE_URL =
  'https://github.com/D3FAULT-web/aggregator-gempa-etl/archive/refs/heads/main.zip';

export interface DownloadZipResult {
  byteLength: number;
  sourceUrl: string;
  fallbackExternal?: boolean;
}

export async function downloadRepoZip(
  urls: readonly string[] = ZIP_CANDIDATE_URLS
): Promise<DownloadZipResult> {
  let lastReason = 'Berkas arsip tidak tersedia.';
  let allMissingLocally = true;

  for (const url of urls) {
    try {
      const response = await fetch(url, {
        credentials: 'same-origin',
        cache: 'no-store',
      });

      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (response.status === 404 || contentType.includes('text/html')) {
        lastReason = `Arsip lokal tidak ditemukan di ${url}`;
        continue;
      }
      allMissingLocally = false;

      if (!response.ok) {
        lastReason = `HTTP ${response.status} dari ${url}`;
        continue;
      }

      const buffer = await response.arrayBuffer();
      const bytes = new Uint8Array(buffer);

      if (!isValidZipBuffer(bytes, 50_000)) {
        lastReason = `Berkas dari ${url} rusak atau terpotong (${bytes.length} byte).`;
        continue;
      }

      const blob = new Blob([bytes], { type: 'application/zip' });
      const blobUrl = URL.createObjectURL(blob);

      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = ZIP_FILENAME;
      anchor.rel = 'noopener';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();

      window.setTimeout(() => {
        if (anchor.parentNode) {
          anchor.parentNode.removeChild(anchor);
        }
      }, 250);

      window.setTimeout(() => {
        URL.revokeObjectURL(blobUrl);
      }, 60_000);

      return {
        byteLength: bytes.length,
        sourceUrl: url,
      };
    } catch (err) {
      allMissingLocally = false;
      lastReason = err instanceof Error ? err.message : 'Gagal mengambil arsip ZIP.';
    }
  }

  if (allMissingLocally) {
    const anchor = document.createElement('a');
    anchor.href = GITHUB_ARCHIVE_URL;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    window.setTimeout(() => {
      if (anchor.parentNode) {
        anchor.parentNode.removeChild(anchor);
      }
    }, 250);
    return {
      byteLength: 0,
      sourceUrl: GITHUB_ARCHIVE_URL,
      fallbackExternal: true,
    };
  }

  throw new Error(lastReason);
}
