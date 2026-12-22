import { memo, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { api, type Country, type PointItem, type Selection } from './api';
import { MIN_QUERY, type SearchResult } from './lib/pointSearch';
import { treeKey, type TreeRow } from './treeNav';

interface Props {
  title: string;
  countries: Country[];
  selected: Selection | null;
  onPick(s: Selection): void;
}

const MAX_RESULTS = 200;
const pointId = (country: string, name: string) => `${country}/${name}`;

interface RowProps {
  row: TreeRow;
  domId: string;
  level: number;
  detail?: string;
  active: boolean;
  selected: boolean;
}

const Row = memo(function Row({ row, domId, level, detail, active, selected }: RowProps) {
  const country = row.kind === 'country';
  return (
    <div
      id={domId} role="treeitem" aria-level={level} data-id={row.id}
      aria-expanded={country ? row.open : undefined} aria-selected={country ? undefined : selected}
      className={`row ${row.kind} level${level}${active ? ' active' : ''}${selected ? ' sel' : ''}`}
    >
      <span className="mark" aria-hidden="true">{country ? (row.open ? '\u25BE' : '\u25B8') : selected ? '\u2713' : ''}</span>
      <span>{country ? row.label : row.name}{detail && <span className="secondary"> {detail}</span>}</span>
    </div>
  );
});

// Two-level tree: countries as roots, operational points as children. Only the expanded country's points are
// loaded; opening another country collapses the previous one. Typing in the search field lists matching points
// from every country instead. The tree is one tab stop and tracks the active row with aria-activedescendant.
export default function CountryTree({ title, countries, selected, onPick }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [points, setPoints] = useState<PointItem[]>([]);
  const [message, setMessage] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<SearchResult | null>(null);
  const wanted = useRef<string | null>(null);
  const tree = useRef<HTMLDivElement>(null);
  const uid = useId();
  const searching = query.trim().length >= MIN_QUERY;

  // A reload replaces every point, so an open country or search result may be stale.
  useEffect(() => {
    wanted.current = null;
    setOpen(null);
    setPoints([]);
    setMessage('');
  }, [countries]);

  useEffect(() => {
    if (!searching) { setFound(null); return; }
    let live = true;
    const id = setTimeout(() => {
      void api.searchPoints(query, MAX_RESULTS).then(r => {
        if (!live) return;
        setFound(r);
        setActive(null);
      });
    }, 150);
    return () => { live = false; clearTimeout(id); };
  }, [query, searching, countries]);

  const rows = useMemo<TreeRow[]>(() => {
    if (searching) return (found?.items ?? []).map(p => ({ kind: 'point', id: pointId(p.country, p.name), ...p }));
    return countries.flatMap<TreeRow>(c => {
      const root: TreeRow = { kind: 'country', id: c.code, code: c.code, label: `${c.name} (${c.count})`, open: open === c.code };
      return root.open
        ? [root, ...points.map<TreeRow>(p => ({ kind: 'point', id: pointId(c.code, p.name), country: c.code, name: p.name }))]
        : [root];
    });
  }, [searching, found, countries, open, points]);

  const names = useMemo(() => new Map(countries.map(c => [c.code, c.name])), [countries]);
  const activeIndex = Math.max(0, rows.findIndex(r => r.id === active));
  const domId = (i: number) => `${uid}-${i}`;
  const selectedId = selected && pointId(selected.country, selected.name);

  async function toggle(code: string) {
    const closing = open === code;
    wanted.current = closing ? null : code;
    setActive(code);
    setPoints([]);
    setOpen(closing ? null : code);
    setMessage(closing ? '' : 'Loading...');
    if (closing) return;
    try {
      const p = await api.points(code);
      if (wanted.current !== code) return;
      setPoints(p);
      setMessage('');
    } catch (e) {
      if (wanted.current === code) setMessage('Could not load the points: ' + (e as Error).message);
    }
  }

  function activate(row: TreeRow) {
    setActive(row.id);
    if (row.kind === 'country') void toggle(row.code);
    else onPick({ country: row.country, name: row.name });
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const a = treeKey(rows, rows[activeIndex]?.id ?? null, e.key);
    if (!a) return;
    e.preventDefault();
    if (a.type === 'move') {
      setActive(a.id);
      document.getElementById(domId(rows.findIndex(r => r.id === a.id)))?.scrollIntoView({ block: 'nearest' });
    } else if (a.type === 'toggle') void toggle(a.code);
    else activate(a.row);
  }

  const hint = !searching ? message
    : !found ? 'Searching...'
    : found.total === 0 ? 'No operational point matches.'
    : found.total > found.items.length ? `First ${found.items.length} of ${found.total} matches. Type more to narrow the list.`
    : `${found.total} ${found.total === 1 ? 'match' : 'matches'}`;

  return (
    <section className="panel tree" aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`}>{title}</h2>
      <input
        type="search" value={query} onChange={e => setQuery(e.target.value)} disabled={countries.length === 0}
        placeholder="Search all countries" aria-label={`Search ${title.toLowerCase()} point in all countries`}
        onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); tree.current?.focus(); } }}
      />
      <div className="secondary hint" role="status">{hint}</div>
      <div
        ref={tree} className="scroll" role="tree" tabIndex={0} aria-labelledby={`${uid}-title`}
        aria-activedescendant={rows.length ? domId(activeIndex) : undefined}
        onKeyDown={onKeyDown}
        onClick={e => {
          const id = (e.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id;
          const row = rows.find(r => r.id === id);
          if (row) activate(row);
        }}
      >
        {rows.map((r, i) => (
          <Row
            key={r.id} row={r} domId={domId(i)} level={r.kind === 'country' || searching ? 1 : 2}
            detail={searching && r.kind === 'point' ? names.get(r.country) ?? r.country : undefined}
            active={i === activeIndex} selected={r.id === selectedId}
          />
        ))}
      </div>
    </section>
  );
}
