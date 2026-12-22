/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** SPARQL endpoint used by the browser; defaults to the dev/preview proxy /sparql in dev and to ERA in builds. */
  readonly VITE_SPARQL_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
