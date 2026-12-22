import { useState } from 'react';
import { api, type Country, type PointItem, type Selection } from './api';

interface Props {
  title: string;
  countries: Country[];
  selected: Selection | null;
  onPick(s: Selection): void;
}

// Two-level tree: countries as roots, operational points as children. Only the expanded country's points are
// loaded; opening another country collapses the previous one and discards its points.
export default function CountryTree({ title, countries, selected, onPick }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [points, setPoints] = useState<PointItem[]>([]);
  const [loading, setLoading] = useState(false);

  async function toggle(code: string) {
    if (open === code) { setOpen(null); setPoints([]); return; }
    setOpen(code);
    setPoints([]);
    setLoading(true);
    try {
      const p = await api.points(code);
      setOpen(cur => { if (cur === code) setPoints(p); return cur; });
    } finally { setLoading(false); }
  }

  return (
    <fieldset className="group tree">
      <legend>{title}</legend>
      <ul>
        {countries.map(c => (
          <li key={c.code}>
            <div className="country" onClick={() => void toggle(c.code)}>
              {open === c.code ? '\u25BE' : '\u25B8'} {c.name} ({c.count})
            </div>
            {open === c.code && (
              <ul className="points">
                {loading && <li className="hint">...</li>}
                {points.map(p => (
                  <li
                    key={p.name}
                    className={selected?.country === c.code && selected.name === p.name ? 'sel' : ''}
                    onClick={() => onPick({ country: c.code, name: p.name })}
                  >
                    {p.name}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
