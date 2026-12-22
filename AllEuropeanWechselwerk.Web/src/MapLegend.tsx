import type { ReactNode } from 'react';
import { REJECTED_PATH } from './routeMap';

const Glyph = ({ children }: { children: ReactNode }) => (
  <svg width="20" height="16" viewBox="0 0 20 16" aria-hidden="true">{children}</svg>
);

// Part of the captured element, so the legend follows the map image into the Word route book.
export default function MapLegend() {
  return (
    <ul className="legend" aria-label="Map legend">
      <li><span className="end-pin start" aria-hidden="true">A</span>Start</li>
      <li><span className="end-pin dest" aria-hidden="true">B</span>Destination</li>
      <li><Glyph><line className="m-route" x1="0" y1="8" x2="20" y2="8" /></Glyph>Route along the track</li>
      <li><Glyph><circle className="m-point" cx="10" cy="8" r="5" /></Glyph>Operational point</li>
      <li><Glyph><circle className="m-approx" cx="10" cy="8" r="5" /></Glyph>Approximate position</li>
      <li><Glyph><path className="m-rejected" d={REJECTED_PATH} transform="translate(2 0)" /></Glyph>RINF coordinate not used</li>
      <li><Glyph><circle className="m-nearby" cx="10" cy="8" r="3" /></Glyph>By the track, not in the ERA route</li>
    </ul>
  );
}
