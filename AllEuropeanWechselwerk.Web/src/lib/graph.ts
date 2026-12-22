import type { RouteResult, PathStep } from './types.ts';

export type Edge = [to: string, km: number];
export type Graph = Map<string, Edge[]>;

export interface Section {
  a: string;
  b: string;
  km: number;
}

function addEdge(graph: Graph, from: string, to: string, km: number) {
  let list = graph.get(from);
  if (!list) graph.set(from, (list = []));
  list.push([to, km]);
}

/** Undirected graph over SectionOfLine edges. */
export function buildGraph(sections: Section[]): Graph {
  const graph: Graph = new Map();
  for (const s of sections) {
    addEdge(graph, s.a, s.b, s.km);
    addEdge(graph, s.b, s.a, s.km);
  }
  return graph;
}

/**
 * Border points of neighbouring countries often have separate operational points but share a reference border
 * point (EU code). Links those at zero distance so routes can cross borders. Returns the number of links added.
 */
export function addBorderLinks(graph: Graph, borders: [op: string, ref: string][]): { links: number; shared: number } {
  const groups = new Map<string, Set<string>>();
  const join = (code: string, uri: string) => {
    let set = groups.get(code);
    if (!set) groups.set(code, (set = new Set()));
    set.add(uri);
  };
  for (const [op, ref] of borders) join(ref, op);
  // Operational points identified by an EU border code in their own URI.
  for (const uri of [...graph.keys()]) {
    const last = uri.slice(uri.lastIndexOf('/') + 1);
    if (/^EU\d{5}$/.test(last)) join(last, uri);
  }
  let links = 0;
  let shared = 0;
  for (const set of groups.values()) {
    if (set.size < 2) continue;
    shared++;
    const [first, ...rest] = [...set];
    for (const other of rest) {
      addEdge(graph, first, other, 0);
      addEdge(graph, other, first, 0);
      links++;
    }
  }
  return { links, shared };
}

class MinHeap {
  private keys: string[] = [];
  private prios: number[] = [];

  get size() {
    return this.keys.length;
  }

  push(key: string, prio: number) {
    this.keys.push(key);
    this.prios.push(prio);
    let i = this.keys.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.prios[p] <= this.prios[i]) break;
      this.swap(i, p);
      i = p;
    }
  }

  pop(): [string, number] | undefined {
    if (this.keys.length === 0) return undefined;
    const top: [string, number] = [this.keys[0], this.prios[0]];
    const lastKey = this.keys.pop()!;
    const lastPrio = this.prios.pop()!;
    if (this.keys.length > 0) {
      this.keys[0] = lastKey;
      this.prios[0] = lastPrio;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.keys.length && this.prios[l] < this.prios[m]) m = l;
        if (r < this.keys.length && this.prios[r] < this.prios[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }

  private swap(a: number, b: number) {
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
    [this.prios[a], this.prios[b]] = [this.prios[b], this.prios[a]];
  }
}

/** Dijkstra from any start URI to the nearest target URI. */
export function findShortestRoute(graph: Graph, fromUris: string[], toUris: string[]): RouteResult | null {
  const targets = new Set(toUris);
  const dist = new Map<string, number>();
  const prev = new Map<string, string>();
  const queue = new MinHeap();
  for (const s of fromUris) {
    dist.set(s, 0);
    queue.push(s, 0);
  }
  for (let item = queue.pop(); item; item = queue.pop()) {
    const [u, d] = item;
    if (d > dist.get(u)!) continue;
    if (targets.has(u)) {
      const steps: PathStep[] = [];
      for (let cur: string | undefined = u; cur !== undefined; cur = prev.get(cur)) steps.push({ uri: cur, cumulativeKm: dist.get(cur)! });
      steps.reverse();
      return { distanceKm: d, steps };
    }
    for (const [next, km] of graph.get(u) ?? []) {
      const nd = d + km;
      const old = dist.get(next);
      if (old === undefined || nd < old) {
        dist.set(next, nd);
        prev.set(next, u);
        queue.push(next, nd);
      }
    }
  }
  return null;
}
