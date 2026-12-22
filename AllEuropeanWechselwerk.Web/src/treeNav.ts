export type TreeRow =
  | { kind: 'country'; id: string; code: string; label: string; open: boolean }
  | { kind: 'point'; id: string; country: string; name: string };

export type TreeAction = { type: 'move'; id: string } | { type: 'toggle'; code: string } | { type: 'pick'; row: TreeRow & { kind: 'point' } };

/** ARIA tree view keyboard pattern over the visible rows. Returns null for keys the tree does not use. */
export function treeKey(rows: TreeRow[], activeId: string | null, key: string): TreeAction | null {
  if (rows.length === 0) return null;
  const at = Math.max(0, rows.findIndex((r) => r.id === activeId));
  const row = rows[at];
  const move = (i: number): TreeAction => ({ type: 'move', id: rows[Math.min(Math.max(i, 0), rows.length - 1)].id });
  switch (key) {
    case 'ArrowDown': return move(at + 1);
    case 'ArrowUp': return move(at - 1);
    case 'PageDown': return move(at + 10);
    case 'PageUp': return move(at - 10);
    case 'Home': return move(0);
    case 'End': return move(rows.length - 1);
    case 'ArrowRight':
      if (row.kind !== 'country') return null;
      return row.open ? (rows[at + 1]?.kind === 'point' ? move(at + 1) : null) : { type: 'toggle', code: row.code };
    case 'ArrowLeft': {
      if (row.kind === 'country') return row.open ? { type: 'toggle', code: row.code } : null;
      const parent = rows.findLastIndex((r, i) => i < at && r.kind === 'country');
      return parent < 0 ? null : move(parent);
    }
    case 'Enter':
    case ' ':
      return row.kind === 'country' ? { type: 'toggle', code: row.code } : { type: 'pick', row };
    default: return null;
  }
}
