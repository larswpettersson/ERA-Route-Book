import type { CSSProperties } from 'react';

type Vars = CSSProperties & Record<'--k' | '--s', number | string>;

const sleepers = Array.from({ length: 8 }, (_, i) => -0.2 * i);
const tufts: { k: number; delay: number }[] = [
  { k: -190, delay: 0 }, { k: -120, delay: -1.1 }, { k: -230, delay: -2.2 },
  { k: 170, delay: -0.5 }, { k: 110, delay: -1.6 }, { k: 220, delay: -2.7 },
];
const TUFT = 'M-7 0 L-4 -11 L-1 0 L2 -14 L5 0 L8 -9 L9 0Z';

// Overlay shown on the map while the rail route is drawn: head-on view of a locomotive on a track, with sleepers
// and scrub rushing past to give the impression of travelling along the rail.
export default function Spinner() {
  return (
    <div className="spin" role="status">
      <div className="card">
        <div className="scene">
          <svg width="400" height="160" viewBox="0 30 400 160" aria-hidden="true">
            <path d="M0 108 L40 96 L70 100 L105 88 L140 100 L170 104 L178 108 Z" fill="var(--background-elevated)" stroke="currentColor" strokeWidth="2" />
            <path d="M222 108 L240 96 L262 88 L285 78 L300 90 L325 82 L360 96 L400 92 V108 Z" fill="var(--background-elevated)" stroke="currentColor" strokeWidth="2" />
            <path d="M250 108 L275 96 L290 90 L305 100 L330 108 Z" fill="currentColor" />
            <path d="M60 108 L90 100 L120 108 Z" fill="currentColor" />
            <rect x="0" y="111" width="400" height="2.5" fill="currentColor" />
            <g fill="currentColor">
              <circle cx="30" cy="125" r="1.3" /><circle cx="70" cy="135" r="1.3" /><circle cx="110" cy="122" r="1" />
              <circle cx="320" cy="124" r="1.3" /><circle cx="360" cy="140" r="1.3" /><circle cx="290" cy="132" r="1" />
            </g>
            <g fill="currentColor">
              {sleepers.map(d => (
                <rect key={d} className="sl" x="-100" y="-3.5" width="200" height="7" style={{ animationDelay: `${d}s` }} />
              ))}
            </g>
            <g fill="var(--background-elevated)" stroke="currentColor" strokeWidth="1">
              <polygon points="196,112 198.5,112 123,190 111,190" />
              <polygon points="201.5,112 204,112 289,190 277,190" />
            </g>
            <g fill="currentColor">
              {tufts.map(t => (
                <path key={t.k} className="tf" d={TUFT} style={{ '--k': t.k, '--s': 1, animationDelay: `${t.delay}s` } as Vars} />
              ))}
            </g>
            <g className="loco">
              <path d="M178 112 V62 Q178 46 190 46 H210 Q222 46 222 62 V112 Z" fill="currentColor" />
              <rect x="195" y="41" width="10" height="5" rx="1" fill="currentColor" />
              <rect x="197" y="42.5" width="6" height="2" fill="var(--background-elevated)" />
              <rect x="186" y="53" width="28" height="24" rx="2" fill="currentColor" stroke="var(--background-elevated)" strokeWidth="1.4" />
              <rect x="189" y="56" width="22" height="18" fill="currentColor" />
              <line x1="200" y1="56" x2="200" y2="74" stroke="var(--background-elevated)" strokeWidth="1" />
              <g stroke="var(--background-elevated)" strokeWidth="1">
                <line x1="180" y1="60" x2="185" y2="60" /><line x1="180" y1="64" x2="185" y2="64" /><line x1="180" y1="68" x2="185" y2="68" />
                <line x1="215" y1="60" x2="220" y2="60" /><line x1="215" y1="64" x2="220" y2="64" /><line x1="215" y1="68" x2="220" y2="68" />
              </g>
              <rect x="181" y="82" width="38" height="3" fill="var(--background-elevated)" />
              <circle className="lamp" cx="186" cy="92" r="2.4" fill="var(--background-elevated)" />
              <circle className="lamp" cx="214" cy="92" r="2.4" fill="var(--background-elevated)" />
              <circle cx="200" cy="94" r="2" fill="var(--background-elevated)" />
              <rect x="181" y="101" width="7" height="4" fill="var(--background-elevated)" />
              <rect x="212" y="101" width="7" height="4" fill="var(--background-elevated)" />
              <rect x="188" y="106" width="24" height="6" fill="currentColor" stroke="var(--background-elevated)" strokeWidth=".8" />
            </g>
          </svg>
        </div>
        Drawing the rail route...
      </div>
    </div>
  );
}
