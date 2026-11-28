import { Component, Suspense, lazy, useContext, useState, type ReactNode } from 'react';
import { t } from '@/lib/i18n';
import { BaseMapModeContext } from './base-map-context';
import { FallbackMap, type MapViewProps } from './FallbackMap';
import { hasWebGl } from './map-model';

// MapLibre is loaded only when a map is shown (separate chunk of the extension).
const MapLibreMap = lazy(() => import('./MapLibreMap'));

class MapBoundary extends Component<{ onError: () => void; children: ReactNode }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    this.props.onError();
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Grid map: MapLibre over the base map of the build (a public tile service
 * by default, see `provider.ts`), or the SVG fallback (neutral background,
 * lat/lng lines, pins) when the user turned the base map off, WebGL is
 * missing or the base map cannot be loaded. Nothing is requested while the
 * setting is still being read, nor when it is "none".
 */
export function GridMap(props: MapViewProps) {
  const baseMap = useContext(BaseMapModeContext);
  const [mode, setMode] = useState<'gl' | 'fallback'>(() => (hasWebGl() ? 'gl' : 'fallback'));
  if (baseMap === null) return <FallbackMap {...props} />;
  if (baseMap === 'none') return <FallbackMap {...props} note={t('map.off')} />;
  if (mode === 'fallback') return <FallbackMap {...props} note={t('map.fallback')} />;
  return (
    <MapBoundary onError={() => setMode('fallback')}>
      <Suspense fallback={<FallbackMap {...props} />}>
        <MapLibreMap {...props} onFail={() => setMode('fallback')} />
      </Suspense>
    </MapBoundary>
  );
}
