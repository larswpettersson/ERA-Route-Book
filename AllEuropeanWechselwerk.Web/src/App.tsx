import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Country, type RouteDto, type Selection } from './api';
import CountryTree from './CountryTree';
import MapView from './MapView';
import DetailsDialog from './DetailsDialog';
import ThemeToggle from './ThemeToggle';
import type { RouteMap } from './routeMap';
import { applyTheme, initialTheme, storeTheme, type Theme } from './theme';

const mmss = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
const clock = (d: Date) => d.toLocaleTimeString('sv-SE');
const label = (s: Selection | null) => (s ? `${s.name} (${s.country})` : 'Not chosen');
const same = (a: Selection | null, b: Selection | null) => a?.country === b?.country && a?.name === b?.name;

function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

const SHAPE_STYLES = ['stroke', 'stroke-width', 'stroke-dasharray', 'fill', 'fill-opacity'];

// Screenshot of the map for the Word route book; the export still works without it. The document is always light.
async function capture(el: HTMLElement | null, map: RouteMap | null, theme: Theme): Promise<Uint8Array | null> {
  if (!el || !map) return null;
  if (theme === 'light') return screenshot(el);
  el.dataset.theme = 'light';
  try {
    await map.setTheme('light');
    return await screenshot(el);
  } finally {
    delete el.dataset.theme;
    void map.setTheme(theme);
  }
}

async function screenshot(el: HTMLElement): Promise<Uint8Array> {
  const { toPng } = await import('html-to-image');
  // html-to-image does not copy stylesheet rules to shapes inside an SVG, so the map symbols get them inline.
  const shapes = [...el.querySelectorAll<SVGElement>('[class*="m-"]:is(path, circle, line)')];
  for (const shape of shapes) {
    const css = getComputedStyle(shape);
    for (const name of SHAPE_STYLES) shape.style.setProperty(name, css.getPropertyValue(name));
  }
  const url = await toPng(el, {
    cacheBust: false, skipFonts: true, backgroundColor: '#ffffff',
    filter: n => !(n instanceof Element && n.classList.contains('spin')),
  }).finally(() => {
    // Left in place they would keep the symbols from following the theme.
    for (const shape of shapes) for (const name of SHAPE_STYLES) shape.style.removeProperty(name);
  });
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export default function App() {
  const [countries, setCountries] = useState<Country[]>([]);
  const [from, setFrom] = useState<Selection | null>(null);
  const [to, setTo] = useState<Selection | null>(null);
  const [route, setRoute] = useState<RouteDto | null>(null);
  const [searched, setSearched] = useState<{ from: Selection; to: Selection } | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [exporting, setExporting] = useState('');
  const [logs, setLogs] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [fraction, setFraction] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [eta, setEta] = useState('');
  const [details, setDetails] = useState<{ uri: string; title: string } | null>(null);
  const [localFiles, setLocalFiles] = useState<string[]>([]);
  const [theme, setTheme] = useState(initialTheme);
  const [capturing, setCapturing] = useState(false);
  const mapEl = useRef<HTMLDivElement>(null);
  const routeMap = useRef<RouteMap | null>(null);
  const next = useRef(0);
  const wasReady = useRef(false);
  const logBox = useRef<HTMLDivElement>(null);

  const log = useCallback((m: string) => setLogs(l => [...l, `[${clock(new Date())}] ${m}`]), []);

  // Polls the in-browser API for loading progress and its log lines.
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const s = await api.status(next.current);
        if (stop) return;
        next.current = s.next;
        if (s.logs.length) setLogs(l => [...l, ...s.logs]);
        setLoading(s.busy);
        setFraction(s.fraction);
        setElapsed(s.elapsedSeconds);
        if (s.error) setStatus('Error: ' + s.error);
        if (s.busy) {
          const remaining = s.fraction > 0.01 ? s.elapsedSeconds * (1 - s.fraction) / s.fraction : 0;
          setEta(s.fraction > 0.01
            ? `${Math.round(s.fraction * 100)} % - elapsed ${mmss(s.elapsedSeconds)}, estimated remaining ${mmss(remaining)} (finish ~${clock(new Date(Date.now() + remaining * 1000))})`
            : `Elapsed ${mmss(s.elapsedSeconds)} - estimating remaining time...`);
        } else if (s.ready || s.error) {
          setEta(`Finished in ${mmss(s.elapsedSeconds)}`);
        }
        if (s.ready && !s.busy && !wasReady.current) {
          wasReady.current = true;
          const [c, local] = await Promise.all([api.countries(), api.localCacheFiles()]);
          if (stop) return;
          setCountries(c);
          setLocalFiles(local);
          if (!s.error) setStatus(`${c.length} countries available. Open a country or search to pick a point.`);
        }
      } catch { /* not loaded yet */ }
    };
    const id = setInterval(tick, 1000);
    void tick();
    return () => { stop = true; clearInterval(id); };
  }, []);

  useEffect(() => { logBox.current?.scrollTo({ top: logBox.current.scrollHeight }); }, [logs]);

  async function refresh() {
    wasReady.current = false;
    setCountries([]);
    setFrom(null); setTo(null); setRoute(null);
    setLoading(true);
    await api.refresh();
  }

  async function resetCache() {
    wasReady.current = false;
    setCountries([]);
    setFrom(null); setTo(null); setRoute(null);
    setLoading(true);
    await api.resetLocalCache();
  }

  async function search() {
    if (!from || !to) return;
    setSearching(true);
    setRoute(null);
    setStatus('Searching for the shortest route...');
    try {
      const r = await api.route(from, to);
      setStatus(r.summary);
      setRoute(r);
      setSearched({ from, to });
    } catch (e) {
      setStatus('Error: ' + (e as Error).message);
    } finally { setSearching(false); }
  }

  async function exportWord() {
    if (!route) return;
    setExporting('word');
    log('Route book: building Word document (this can take a while)...');
    try {
      let png: Uint8Array | null = null;
      setCapturing(true);
      try { png = await capture(mapEl.current, routeMap.current, theme); }
      catch (e) { log('Map capture failed: ' + (e as Error).message); }
      finally { setCapturing(false); }
      const { blob, name, problem } = await api.exportWord(route.routeId, png);
      save(blob, name);
      setStatus(`Route book saved: ${name}${problem && `. ${problem} The document says so.`}`);
    } catch (e) { setStatus('Error: the Word export failed. ' + (e as Error).message); }
    finally { setExporting(''); }
  }

  async function exportD2() {
    if (!route) return;
    setExporting('d2');
    log('D2 route book: collecting data (this can take a while)...');
    try {
      const { json, html, problem } = await api.exportD2(route.routeId);
      save(json.blob, json.name);
      save(html.blob, html.name);
      const url = URL.createObjectURL(html.blob);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setStatus(`D2 route book saved: ${html.name}${problem && `. ${problem} The document says so.`}`);
    } catch (e) { setStatus('Error: the D2 export failed. ' + (e as Error).message); }
    finally { setExporting(''); }
  }

  function changeTheme(t: Theme) {
    applyTheme(t);
    storeTheme(t);
    setTheme(t);
  }

  function showPoint(uri: string) {
    const p = route?.path.find(x => x.uri === uri);
    if (p) setDetails({ uri, title: p.signature ? `${p.signature}  ${p.name}` : p.name });
  }

  const ready = countries.length > 0 && !loading;
  // A route for other points than the chosen ones is still shown, but searching is the next step again.
  const current = !!route && !!searched && same(searched.from, from) && same(searched.to, to);
  const hint = loading ? 'Loading data. You can search when it is finished.'
    : !ready ? 'No data is loaded. Try Refresh from ERA.'
    : searching ? 'Searching...'
    : exporting ? 'Collecting data for the export. This can take a while.'
    : !from && !to ? 'Choose a start and a destination in the lists to the left.'
    : !from ? 'Choose a start in the From list.'
    : !to ? 'Choose a destination in the To list.'
    : !route ? 'Find a route to be able to export it.'
    : !current ? 'The route shown is for your previous choice. Search again to update it.'
    : '';

  return (
    <div className="app">
      <header className="top">
        <div className="title">
          <h1>All European Wechselwerk</h1>
          <ThemeToggle theme={theme} disabled={capturing} onChange={changeTheme} />
        </div>
        <div className="controls">
          <dl className="choice">
            <div><dt>From</dt><dd title={label(from)}>{label(from)}</dd></div>
            <div><dt>To</dt><dd title={label(to)}>{label(to)}</dd></div>
          </dl>
          <button disabled={!from && !to} onClick={() => { setFrom(to); setTo(from); }}>Swap From and To</button>
          <button className={current ? '' : 'primary'} aria-describedby="hint"
                  disabled={!ready || searching || !from || !to} onClick={() => void search()}>
            Find shortest route
          </button>
          <button className={current ? 'primary' : ''} aria-describedby="hint"
                  disabled={!route || !!exporting} onClick={() => void exportWord()}>
            {exporting === 'word' ? 'Exporting to Word' : 'Export Route Book (Word)'}
          </button>
          <button aria-describedby="hint" disabled={!route || !!exporting} onClick={() => void exportD2()}>
            {exporting === 'd2' ? 'Exporting D2' : 'Export D2 Route Book (JSON + HTML)'}
          </button>
          <span className="data-actions">
            <button disabled={loading} onClick={() => void refresh()}
                    title="Fetch all operational points and sections again from the ERA Knowledge Graph (slow). On the static site the result is stored in this browser.">
              Refresh from ERA
            </button>
            {localFiles.length > 0 && (
              <button disabled={loading} onClick={() => void resetCache()}
                      title={`This browser uses its own refreshed cache (${localFiles.join(', ')}). Click to go back to the published cache.`}>
                Use published cache
              </button>
            )}
          </span>
        </div>
        <p id="hint" className="hint">{hint}</p>
      </header>
      <main className="main">
        <div className="left">
          <CountryTree title="From" countries={countries} selected={from} onPick={setFrom} />
          <CountryTree title="To" countries={countries} selected={to} onPick={setTo} />
        </div>
        <MapView mapRef={mapEl} routeMap={routeMap} theme={theme} route={route} drawing={drawing} onDrawing={setDrawing} onLog={log} onPointClicked={showPoint} />
        <div className="right">
          <section className="panel timeline" aria-labelledby="route-title">
            <h2 id="route-title">Route</h2>
            {route ? (
              <>
                <p className="result"><strong>{route.from.name} {'\u2192'} {route.to.name}, {route.distanceKm.toFixed(1)} km</strong></p>
                <p className="hint">
                  Shortest registered distance. Not checked against a specific train, for example gauge, electrification or closures.
                  {!route.tracksFetched && ' Running tracks could not be fetched from ERA.'}
                </p>
                <ol className="scroll">
                  {route.path.map((p, i) => (
                    <li key={p.uri + i}>
                      <button className="tl" onClick={() => showPoint(p.uri)}>
                        <span className="dot" aria-hidden="true" />
                        <span>
                          <span className="tl-name">{p.name}</span>
                          <span className="tl-sub">{[p.track, p.km].filter(Boolean).join('  |  ') || `${p.cumulativeKm.toFixed(2)} km`}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            ) : <p className="hint">The operational points along the route are listed here after a search.</p>}
          </section>
          <section className="panel log" aria-labelledby="log-title">
            <h2 id="log-title">Log</h2>
            <div ref={logBox} className="scroll logtext" tabIndex={0} role="region" aria-labelledby="log-title">
              {logs.map((l, i) => <div key={i}>{l}</div>)}
            </div>
          </section>
        </div>
      </main>
      <footer className="bottom">
        {loading && <progress max={100} value={fraction > 0 ? fraction * 100 : undefined} aria-label="Loading data" />}
        <div className="hint">{eta || (loading ? `Elapsed ${mmss(elapsed)}` : '')}</div>
        <div role="status" className={status.startsWith('Error:') ? 'status error' : 'status'}>{status}</div>
      </footer>
      {details && <DetailsDialog uri={details.uri} title={details.title} onClose={() => setDetails(null)} />}
    </div>
  );
}
