import { useEffect, useState } from 'react';
import { api, type PropertyValue } from './api';

interface Props { uri: string; title: string; onClose(): void }

// Everything RINF holds for one operational point.
export default function DetailsDialog({ uri, title, onClose }: Props) {
  const [rows, setRows] = useState<PropertyValue[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setRows(null);
    setError('');
    api.details(uri).then(r => { if (live) setRows(r); }).catch(e => { if (live) setError(String(e.message ?? e)); });
    return () => { live = false; };
  }, [uri]);

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog" onClick={e => e.stopPropagation()}>
        <div className="dlg-head">
          <strong>{title}</strong>
          <button onClick={onClose}>Close</button>
        </div>
        <div className="hint">
          {error ? 'Could not load details: ' + error : rows ? `${rows.length} values registered in RINF.` : 'Loading...'}
        </div>
        <div className="dlg-body">
          <table>
            <thead><tr><th>Property</th><th>Value</th></tr></thead>
            <tbody>{rows?.map((r, i) => <tr key={i}><td>{r.property}</td><td>{r.value}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
