import { describe, expect, it } from 'vitest';
import { getRecommendedSite, INJECTION_ZONES, zoneSupportsRoutes } from '../../src/utils/sites';
import { makeLog } from '../fixtures/factories';

const NOW = new Date('2026-12-16T12:00:00.000Z');
const subqOnly = INJECTION_ZONES.filter((z) => !z.routes.includes('IM')).map((z) => z.id);
const imCapable = INJECTION_ZONES.filter((z) => z.routes.includes('IM')).map((z) => z.id);

describe('zoneSupportsRoutes', () => {
  it('requires the zone to suit every route', () => {
    expect(zoneSupportsRoutes('abd-lu', ['SubQ'])).toBe(true);
    expect(zoneSupportsRoutes('abd-lu', ['SubQ', 'IM'])).toBe(false);
    expect(zoneSupportsRoutes('glute-l', ['SubQ', 'IM'])).toBe(true);
    expect(zoneSupportsRoutes('glute-l', [])).toBe(true);
  });
});

describe('getRecommendedSite with several routes', () => {
  it('only recommends a zone that suits every route in a mixed batch', () => {
    // Abdomen zones are the least recently used (never), but they are SubQ-only
    const logs = imCapable.map((id, i) =>
      makeLog(`l${i}`, { siteId: id, timestamp: new Date(NOW.getTime() - (i + 1) * 3600_000).toISOString() })
    );
    expect(subqOnly).toContain(getRecommendedSite(logs, [], 'SubQ', NOW)?.meta.id);
    const mixed = getRecommendedSite(logs, [], ['SubQ', 'IM'], NOW);
    // Least recently used IM-capable zone is the one logged longest ago (last in the list)
    expect(mixed?.meta.id).toBe(imCapable[imCapable.length - 1]);
  });

  it('accepts a single route or none, as before', () => {
    expect(getRecommendedSite([], [], undefined, NOW)?.meta.id).toBe(INJECTION_ZONES[0].id);
    expect(getRecommendedSite([], [], 'IM', NOW)?.meta.id).toBe(imCapable[0]);
  });

  it('falls back to any enabled zone when no enabled zone suits every route', () => {
    const rec = getRecommendedSite([], imCapable, ['SubQ', 'IM'], NOW);
    expect(subqOnly).toContain(rec?.meta.id);
  });
});
