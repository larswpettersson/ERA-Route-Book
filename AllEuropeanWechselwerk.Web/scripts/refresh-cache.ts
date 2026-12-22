// Refreshes the RINF JSON cache (../AllEuropeanWechselwerk/Data) from the ERA Knowledge Graph.
// Used by the "Refresh ERA cache" GitHub Actions workflow; also runs locally: npm run refresh-cache
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EraService, FILES, type CacheStore } from '../src/lib/era.ts';
import { SparqlClient } from '../src/lib/sparql.ts';

const COUNTRY_URI_PREFIX = 'http://publications.europa.eu/resource/authority/country/';
const COORDS_RE = /^op-coords-([A-Z]{3})\.json$/;

/** Writes cache files into a folder. Reads always miss, so everything is fetched again from ERA. */
export function refreshStore(dir: string): CacheStore {
  return {
    label: dir,
    read: async () => null,
    async write(name, text) {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, name), text);
    },
  };
}

export interface RefreshOptions {
  dataDir: string;
  endpoint: string;
  fetchFn?: typeof fetch;
  log?: (message: string) => void;
}

/** Fetches operational points, sections, border points and every per-country coordinate file already in dataDir. */
export async function refreshCache({ dataDir, endpoint, fetchFn, log = console.log }: RefreshOptions): Promise<string[]> {
  const existing = await fs.readdir(dataDir).catch(() => [] as string[]);
  const sparql = new SparqlClient({ endpoint, fetchFn, log });
  const era = new EraService({ store: refreshStore(dataDir), sparql, log });
  await era.load(true);

  const codes = existing.map((f) => COORDS_RE.exec(f)?.[1]).filter((c): c is string => !!c).sort();
  for (const code of codes) await era.getCoordinatePoints([COUNTRY_URI_PREFIX + code]);
  return [FILES.destinations, FILES.sections, FILES.borders, ...codes.map(FILES.coords)];
}

async function main() {
  const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dataDir = path.resolve(webDir, process.env.ERA_DATA_DIR ?? '../AllEuropeanWechselwerk/Data');
  const endpoint = process.env.ERA_SPARQL_ENDPOINT ?? 'https://rinf.data.era.europa.eu/api/v1/sparql/rinf';
  let fetchFn: typeof fetch | undefined;
  if (process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.https_proxy || process.env.http_proxy) {
    const undici = await import('undici');
    const dispatcher = new undici.EnvHttpProxyAgent();
    fetchFn = ((input: string | URL | Request, init?: RequestInit) =>
      undici.fetch(input as string, { ...(init as object), dispatcher })) as unknown as typeof fetch;
  }
  const t0 = performance.now();
  const files = await refreshCache({ dataDir, endpoint, fetchFn });
  console.log(`Refreshed ${files.length} files in ${dataDir} in ${((performance.now() - t0) / 1000).toFixed(0)}s.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
