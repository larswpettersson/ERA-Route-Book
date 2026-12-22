import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { eraRouteBookServer } from './server/devServer.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

// The RINF JSON cache is shared with the WPF app in ../AllEuropeanWechselwerk/Data (override with ERA_DATA_DIR).
// It is served at /data in dev/preview and copied to dist/data by the build, so the site works as static files.
const dataDir = path.resolve(here, process.env.ERA_DATA_DIR ?? '../AllEuropeanWechselwerk/Data');
const endpoint = process.env.ERA_SPARQL_ENDPOINT ?? 'https://rinf.data.era.europa.eu/api/v1/sparql/rinf';

// Relative base, so the same build works on https://<owner>.github.io/<repo>/ and locally.
export default defineConfig({
  base: './',
  plugins: [react(), eraRouteBookServer({ dataDir, endpoint })],
  server: { port: 5173 },
});
