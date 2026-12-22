import type { Log, Progress } from './types.ts';

export type Row = Record<string, string>;

export const ERA_PREFIXES = 'PREFIX era: <http://data.europa.eu/949/> ';
const PAGE_SIZE = 2000;

/** Flattens a SPARQL JSON result to rows of variable -> value. */
export function parseSparqlJson(json: unknown): Row[] {
  const bindings = (json as { results?: { bindings?: Record<string, { value?: string }>[] } })?.results?.bindings;
  if (!Array.isArray(bindings)) throw new Error('Unexpected SPARQL response (no results.bindings).');
  return bindings.map((b) => {
    const row: Row = {};
    for (const [k, v] of Object.entries(b)) row[k] = v?.value ?? '';
    return row;
  });
}

export interface SparqlClientOptions {
  endpoint: string;
  fetchFn?: typeof fetch;
  log?: Log;
  progress?: Progress;
}

export class SparqlClient {
  readonly endpoint: string;
  private readonly fetchFn: typeof fetch;
  log: Log;
  progress: Progress;
  private connected: Promise<void> | null = null;

  constructor(opts: SparqlClientOptions) {
    this.endpoint = opts.endpoint;
    this.fetchFn = opts.fetchFn ?? ((input, init) => fetch(input, init));
    this.log = opts.log ?? (() => {});
    this.progress = opts.progress ?? (() => {});
  }

  /** Tests the endpoint once with ASK {} so a broken connection is reported clearly. */
  ensureConnected(): Promise<void> {
    if (!this.connected) {
      this.connected = (async () => {
        this.log(`Testing connection to ${this.endpoint}...`);
        try {
          await this.post('ASK {}');
          this.log('  -> connected');
        } catch (e) {
          this.log(`  -> failed: ${(e as Error).message}`);
          throw new Error(
            `Could not reach the SPARQL endpoint (${this.endpoint}). ${(e as Error).message}. ` +
              'Check the network/proxy (HTTPS_PROXY) or set ERA_SPARQL_ENDPOINT / VITE_SPARQL_URL.',
          );
        }
      })();
      this.connected.catch(() => (this.connected = null));
    }
    return this.connected;
  }

  private async post(sparql: string, signal?: AbortSignal): Promise<unknown> {
    const resp = await this.fetchFn(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' },
      body: new URLSearchParams({ query: ERA_PREFIXES + sparql }).toString(),
      signal,
    });
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      throw new Error(`HTTP ${resp.status} ${resp.statusText}${text ? `: ${text.slice(0, 300)}` : ''}`);
    }
    return resp.json();
  }

  async query(sparql: string, signal?: AbortSignal): Promise<Row[]> {
    signal?.throwIfAborted();
    await this.ensureConnected();
    return parseSparqlJson(await this.post(sparql, signal));
  }

  async count(pattern: string, signal?: AbortSignal): Promise<number> {
    this.log(`COUNT query: ${pattern}`);
    const t0 = performance.now();
    const rows = await this.query(`SELECT (COUNT(*) AS ?n) WHERE { ${pattern} }`, signal);
    const n = parseInt(rows[0]?.n ?? '0', 10);
    this.log(`  -> ${n} rows in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
    return n;
  }

  async paged(
    label: string, select: string, pattern: string, orderBy: string, total: number,
    progressStart: number, progressEnd: number, signal?: AbortSignal,
  ): Promise<Row[]> {
    const all: Row[] = [];
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    for (let page = 0; page < pages; page++) {
      this.log(`${label}: requesting page ${page + 1}/${pages} (offset ${page * PAGE_SIZE})...`);
      const t0 = performance.now();
      const rows = await this.query(
        `SELECT ${select} WHERE { ${pattern} } ORDER BY ${orderBy} LIMIT ${PAGE_SIZE} OFFSET ${page * PAGE_SIZE}`, signal);
      for (const r of rows) all.push(r);
      this.log(`${label}: page ${page + 1}/${pages} returned ${rows.length} rows in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
      this.progress(progressStart + ((progressEnd - progressStart) * (page + 1)) / pages);
      if (rows.length < PAGE_SIZE) break;
    }
    return all;
  }
}
