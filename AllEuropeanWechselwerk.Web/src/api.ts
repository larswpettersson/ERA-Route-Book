import { EraService, httpStore } from './lib/era.ts';
import { SparqlClient } from './lib/sparql.ts';
import { indexedDbStore, layeredStore } from './lib/browserCache.ts';
import { BrowserApi } from './browserApi.ts';

export type {
  Country, Download, ExtraPoint, PathPoint, Place, PointItem, PropertyValue, RouteDto, Selection, Status,
} from './browserApi.ts';

export const ERA_ENDPOINT = 'https://rinf.data.era.europa.eu/api/v1/sparql/rinf';

// The dev/preview server proxies /sparql (avoids CORS and honours HTTPS_PROXY); the static site calls ERA directly.
const SPARQL_URL = import.meta.env.VITE_SPARQL_URL || (import.meta.env.DEV ? '/sparql' : ERA_ENDPOINT);
const DATA_BASE = `${import.meta.env.BASE_URL}data/`;

const era = new EraService({
  store: layeredStore(indexedDbStore, httpStore(DATA_BASE)),
  sparql: new SparqlClient({ endpoint: SPARQL_URL }),
});

export const api = new BrowserApi(era, indexedDbStore);
void api.load(false);
