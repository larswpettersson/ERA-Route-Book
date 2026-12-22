import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { api, type PropertyValue } from './api';

interface Props { uri: string; title: string; onClose(): void }

// Everything RINF holds for one operational point. The native modal dialog keeps focus inside and returns it on close.
export default function DetailsDialog({ uri, title, onClose }: Props) {
  const [rows, setRows] = useState<PropertyValue[] | null>(null);
  const [error, setError] = useState('');
  const el = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // A layout effect closes the dialog while it is still in the page; otherwise the browser cannot return focus.
  useLayoutEffect(() => {
    const d = el.current!;
    d.showModal();
    return () => d.close();
  }, []);

  useEffect(() => {
    let live = true;
    setRows(null);
    setError('');
    api.details(uri).then(r => { if (live) setRows(r); }).catch(e => { if (live) setError(String(e.message ?? e)); });
    return () => { live = false; };
  }, [uri]);

  return (
    <dialog
      ref={el} className="dialog" aria-labelledby={titleId}
      onCancel={e => { e.preventDefault(); onClose(); }}
      onClick={e => { if (e.target === el.current) onClose(); }}
    >
      <div className="dlg-inner">
        <div className="dlg-head">
          <h2 id={titleId}>{title}</h2>
          <button onClick={onClose}>Close</button>
        </div>
        <div className="hint" role="status">
          {error ? 'Could not load details: ' + error : rows ? `${rows.length} values registered in RINF.` : 'Loading...'}
        </div>
        <div className="scroll" tabIndex={0} role="region" aria-label="Registered values">
          {rows && rows.length > 0 && (
            <table>
              <thead><tr><th scope="col">Property</th><th scope="col">Value</th></tr></thead>
              <tbody>{rows.map((r, i) => <tr key={i}><td>{r.property}</td><td>{r.value}</td></tr>)}</tbody>
            </table>
          )}
        </div>
      </div>
    </dialog>
  );
}
