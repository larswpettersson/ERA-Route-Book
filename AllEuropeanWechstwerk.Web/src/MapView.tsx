import { useEffect, useRef, type RefObject } from 'react';
import { RouteMap } from './routeMap';
import type { RouteDto } from './api';
import MapLegend from './MapLegend';
import Spinner from './Spinner';

interface Props {
  /** The element wrapping the map, so it can be captured for the Word route book. */
  mapRef?: RefObject<HTMLDivElement | null>;
  route: RouteDto | null;
  drawing: boolean;
  onDrawing(busy: boolean): void;
  onLog(message: string): void;
  onPointClicked(uri: string): void;
}

// Leaflet map; the drawing logic lives in routeMap.ts.
export default function MapView({ mapRef, route, drawing, onDrawing, onLog, onPointClicked }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<RouteMap | null>(null);
  const handlers = useRef({ onDrawing, onLog, onPointClicked });
  handlers.current = { onDrawing, onLog, onPointClicked };

  useEffect(() => {
    const m = new RouteMap(el.current!, {
      log: msg => handlers.current.onLog('Map: ' + msg),
      busy: b => handlers.current.onDrawing(b),
      pointClicked: uri => handlers.current.onPointClicked(uri),
    });
    map.current = m;
    const ro = new ResizeObserver(() => m.invalidate());
    ro.observe(el.current!);
    return () => { ro.disconnect(); m.destroy(); map.current = null; };
  }, []);

  useEffect(() => { void map.current?.draw(route); }, [route]);

  return (
    <div className="mapwrap" ref={mapRef}>
      <div className="map-area">
        <div ref={el} className="map" role="region" aria-label="Map of the route" />
        {drawing && <Spinner />}
      </div>
      {route && <MapLegend />}
    </div>
  );
}
