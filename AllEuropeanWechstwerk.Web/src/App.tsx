import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Country, type RouteDto, type Selection } from './api';
import CountryTree from './CountryTree';
import MapView from './MapView';
import DetailsDialog from './DetailsDialog';

const mmss = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
const clock = (d: Date) => d.toLocaleTimeString('sv-SE');
const label = (s: Selection | null) => (s ? `${s.name} (${s.country})` : '(none)');

function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// Screenshot of the map for the Word route book; the export still works without it.
async function capture(el: HTMLElement | null): Promise<Uint8Array | null> {
  if (!el) return null;
  const { toPng } = await import('html-to-image');
  const url = await toPng(el, { cacheBust: false, skipFonts: true });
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
  const mapEl = useRef<HTMLDivElement>(null);
  const next = useRef(0);
  const wasReady = useRef(false);
  const logEnd = useRef<HTMLDivElement>(null);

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
          if (!s.error) setStatus(`${c.length} countries available. Expand a country to pick a point.`);
        }
      } catch { /* not loaded yet */ }
    };
    const id = setInterval(tick, 1000);
    void tick();
    return () => { stop = true; clearInterval(id); };
  }, []);

  useEffect(() => { logEnd.current?.scrollIntoView({ block: 'end' }); }, [logs]);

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
    if (!from || !to) { setStatus('Pick both a start and an end point in the trees.'); return; }
    setSearching(true);
    setRoute(null);
    try {
      const r = await api.route(from, to);
      setStatus(r.summary);
      setRoute(r);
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
      try { png = await capture(mapEl.current); } catch (e) { log('Map capture failed: ' + (e as Error).message); }
      const { blob, name } = await api.exportWord(route.routeId, png);
      save(blob, name);
      setStatus('Route book saved: ' + name);
    } catch (e) { setStatus('Export failed: ' + (e as Error).message); }
    finally { setExporting(''); }
  }

  async function exportD2() {
    if (!route) return;
    setExporting('d2');
    log('D2 route book: collecting data (this can take a while)...');
    try {
      const { json, html } = await api.exportD2(route.routeId);
      save(json.blob, json.name);
      save(html.blob, html.name);
      const url = URL.createObjectURL(html.blob);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setStatus('D2 route book saved: ' + html.name);
    } catch (e) { setStatus('D2 export failed: ' + (e as Error).message); }
    finally { setExporting(''); }
  }

  function showPoint(uri: string) {
    const p = route?.path.find(x => x.uri === uri);
    if (p) setDetails({ uri, title: p.signature ? `${p.signature}  ${p.name}` : p.name });
  }

  const ready = countries.length > 0 && !loading;

  return (
    <div className="app">
      <div className="top">
        <b>From:</b><span className="who">{label(from)}</span>
        <b>To:</b><span className="who">{label(to)}</span>
        <button disabled={!ready || searching || !from || !to} onClick={() => void search()}>Find shortest route</button>
        <button disabled={!route || !!exporting} onClick={() => void exportWord()}>
          {exporting === 'word' ? 'Exporting...' : 'Export Route Book (Word)'}
        </button>
        <button disabled={!route || !!exporting} onClick={() => void exportD2()}>
          {exporting === 'd2' ? 'Exporting...' : 'Export D2 Route Book (JSON + HTML)'}
        </button>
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
      </div>
      <div className="main">
        <div className="left">
          <CountryTree title="From (country > point)" countries={countries} selected={from} onPick={setFrom} />
          <CountryTree title="To (country > point)" countries={countries} selected={to} onPick={setTo} />
        </div>
        <MapView mapRef={mapEl} route={route} drawing={drawing} onDrawing={setDrawing} onLog={log} onPointClicked={showPoint} />
        <div className="right">
          <fieldset className="group log">
            <legend>Log</legend>
            <div className="logtext">
              {logs.map((l, i) => <div key={i}>{l}</div>)}
              <div ref={logEnd} />
            </div>
          </fieldset>
          <fieldset className="group timeline">
            <legend>Route: operational points and track</legend>
            {route?.path.map((p, i) => (
              <div key={p.uri + i} className="tl" title={p.signature ? `${p.signature}  ${p.name}` : p.name}
                   onClick={() => setDetails({ uri: p.uri, title: p.signature ? `${p.signature}  ${p.name}` : p.name })}>
                <span className="dot" />
                <div>
                  <div className="tl-name">{p.name}</div>
                  <div className="tl-sub">{p.track}  |  {p.km}</div>
                </div>
              </div>
            ))}
          </fieldset>
        </div>
      </div>
      <div className="bottom">
        {loading && <progress max={100} value={fraction > 0 ? fraction * 100 : undefined} />}
        <div>{eta || (loading ? `Elapsed ${mmss(elapsed)}` : '')}</div>
        <div>{status}</div>
      </div>
      {details && <DetailsDialog uri={details.uri} title={details.title} onClose={() => setDetails(null)} />}
    </div>
  );
}
