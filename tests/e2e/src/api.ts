import { DEFAULT_PARSER_MAP } from '@gbp/maps-parser';
import { API_BASE, json } from './harness';
import type { NetworkHarness } from './network';

/**
 * Stub of our API (apps/api contract) on the fixture host. The extension only
 * reads the parser map from it (`/api/config`); every other path is a 404.
 */
export async function serveOwnApi(net: NetworkHarness): Promise<void> {
  await net.serve(`${API_BASE}/api/**`, async (route, request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/config') {
      await route.fulfill(json({ parserMap: { ...DEFAULT_PARSER_MAP, version: 1 } }));
      return;
    }
    await route.fulfill(json({ error: 'not_found' }, 404));
  });
}
