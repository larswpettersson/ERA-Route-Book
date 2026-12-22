import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addBorderLinks, buildGraph, findShortestRoute } from './graph.ts';

const sections = [
  { a: 'A', b: 'B', km: 5 },
  { a: 'B', b: 'C', km: 5 },
  { a: 'A', b: 'C', km: 12 },
  { a: 'C', b: 'D', km: 1 },
  { a: 'X', b: 'Y', km: 1 },
];

test('finds the shortest path and cumulative distances in both directions', () => {
  const g = buildGraph(sections);
  const r = findShortestRoute(g, ['A'], ['D'])!;
  assert.equal(r.distanceKm, 11);
  assert.deepEqual(r.steps, [
    { uri: 'A', cumulativeKm: 0 },
    { uri: 'B', cumulativeKm: 5 },
    { uri: 'C', cumulativeKm: 10 },
    { uri: 'D', cumulativeKm: 11 },
  ]);
  assert.deepEqual(findShortestRoute(g, ['D'], ['A'])!.steps.map((s) => s.uri), ['D', 'C', 'B', 'A']);
});

test('uses the nearest of several start and end points', () => {
  const g = buildGraph(sections);
  const r = findShortestRoute(g, ['A', 'B'], ['D', 'C'])!;
  assert.equal(r.distanceKm, 5);
  assert.deepEqual(r.steps.map((s) => s.uri), ['B', 'C']);
});

test('returns null when no connection exists', () => {
  assert.equal(findShortestRoute(buildGraph(sections), ['A'], ['Y']), null);
});

test('border links join operational points sharing a reference border point or an EU code', () => {
  const g = buildGraph([
    ...sections,
    { a: 'http://x/se/EU00123', b: 'S1', km: 2 },
    { a: 'http://x/no/EU00123', b: 'N1', km: 3 },
  ]);
  const { links, shared } = addBorderLinks(g, [['D', 'EU00999'], ['X', 'EU00999']]);
  assert.equal(links, 2);
  assert.equal(shared, 2);
  assert.equal(findShortestRoute(g, ['A'], ['Y'])!.distanceKm, 12);
  assert.equal(findShortestRoute(g, ['S1'], ['N1'])!.distanceKm, 5);
});
