/** A named place (station/stop) that may consist of several operational points in the graph. */
export interface Destination {
  name: string;
  /** ISO 3166 alpha-3 code as used by ERA (e.g. SWE). */
  country: string;
  uris: string[];
}

export const displayOf = (d: Destination) => `${d.name} (${d.country})`;

export interface PathStep {
  uri: string;
  cumulativeKm: number;
}

export interface RouteResult {
  distanceKm: number;
  steps: PathStep[];
}

/** One row of the route timeline: point, track used and cumulative distance. */
export interface TrackEntry {
  uri: string;
  name: string;
  signature: string;
  track: string;
  km: string;
  line: string;
}

export const tipOf = (e: TrackEntry) => (e.signature ? `${e.signature}  ${e.name}` : e.name);

export interface PointProperty {
  property: string;
  value: string;
  rawProperty: string;
  rawValue: string;
}

/** An operational point along a route, with name and (when ERA has one) coordinates. */
export interface PathPoint {
  uri: string;
  name: string;
  lat: number | null;
  lon: number | null;
  legKm: number;
  cumulativeKm: number;
  /** ERA country URI. */
  country: string;
}

/** An operational point with ERA coordinates that is not necessarily part of the computed section chain. */
export interface NearbyPoint {
  uri: string;
  name: string;
  lat: number;
  lon: number;
}

export type Log = (message: string) => void;
export type Progress = (fraction: number) => void;
