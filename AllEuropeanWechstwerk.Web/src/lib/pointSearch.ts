export interface PointRef { country: string; name: string }
export interface SearchResult { items: PointRef[]; total: number }

export const MIN_QUERY = 2;

// Letters that NFD does not split into a base letter and an accent.
const LETTERS: Record<string, string> = { ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };

export const foldText = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[øæœßłđðþı]/g, (c) => LETTERS[c]).trim();

/** Case- and accent-insensitive name search. Names that start with the text come first. */
export class PointIndex {
  private readonly entries: { ref: PointRef; key: string }[];

  constructor(points: PointRef[]) {
    this.entries = points.map((ref) => ({ ref, key: foldText(ref.name) }));
  }

  search(query: string, limit: number): SearchResult {
    const q = foldText(query);
    if (q.length < MIN_QUERY) return { items: [], total: 0 };
    const starts: PointRef[] = [];
    const contains: PointRef[] = [];
    for (const e of this.entries) {
      const at = e.key.indexOf(q);
      if (at === 0) starts.push(e.ref);
      else if (at > 0) contains.push(e.ref);
    }
    return { items: [...starts, ...contains].slice(0, limit), total: starts.length + contains.length };
  }
}
