/** Collapses all whitespace runs to single spaces and trims. */
export const clean = (s: string) => s.split(/\s+/).filter(Boolean).join(' ');

export const lastSegment = (uri: string) => uri.slice(uri.lastIndexOf('/') + 1);

export const localName = (uri: string) => uri.slice(Math.max(uri.lastIndexOf('/'), uri.lastIndexOf('#')) + 1);

/** Display value of an RDF object: its label when there is one, else the URI's last segment or the cleaned literal. */
export const displayValue = (o: string, label?: string) =>
  label ? clean(label) : o.includes('://') ? lastSegment(o) : clean(o);

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export const distinct = <T>(items: T[]) => [...new Set(items)];

/** Order-independent key of an edge (ordinal comparison, like string.CompareOrdinal). */
export const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

/** Orders D2 row numbers numerically (3.4.10 after 3.4.9). */
export function compareD2Rows(x: string, y: string): number {
  const a = (x ?? '').split('.');
  const b = (y ?? '').split('.');
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const ai = i < a.length && /^\d+$/.test(a[i]) ? Number(a[i]) : -1;
    const bi = i < b.length && /^\d+$/.test(b[i]) ? Number(b[i]) : -1;
    if (ai !== bi) return ai - bi;
  }
  return 0;
}

export const compareText = (a: string, b: string) => a.localeCompare(b);
export const compareTextIgnoreCase = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' });

/** Parses "POINT(lon lat)" (WKT). */
export function parseWktPoint(wkt: string | undefined): { lat: number; lon: number } | null {
  if (!wkt || !/^POINT/i.test(wkt)) return null;
  const parts = wkt.slice(wkt.indexOf('(') + 1).replace(/\)+$/, '').split(' ').filter(Boolean);
  if (parts.length < 2) return null;
  const lon = Number(parts[0]);
  const lat = Number(parts[1]);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}

export function htmlEncode(s: string | null | undefined): string {
  return (s ?? '').replace(/[&<>"']/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;');
}

export const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

/** Replaces every non letter/digit with '_' and trims underscores (file-name safe). */
export const safeName = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '_').replace(/^_+|_+$/g, '');

const pad = (n: number) => String(n).padStart(2, '0');
export const stamp = (d = new Date()) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
export const formatLocal = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const formatUtc = (iso: string) => {
  const d = new Date(iso);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};
export const formatDuration = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
};

/** Runs fn over items with at most `limit` calls in flight; results keep the input order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
