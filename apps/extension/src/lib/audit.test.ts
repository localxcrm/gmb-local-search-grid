import { describe, expect, it } from 'vitest';
import { fixturePlace } from '@/test/fixtures';
import { buildAuditFields, buildAuditLinks, buildChecklist, safeHttpUrl } from './audit';

describe('Basic Audit data', () => {
  it('lists every field from a full place', () => {
    const fields = Object.fromEntries(buildAuditFields(fixturePlace()).map((f) => [f.id, f.value]));
    expect(fields).toMatchObject({
      placeId: 'ChIJSyntheticPadariaLua0001',
      cid: '16406829232824261652',
      kgId: '/g/11synthetic01',
      featureId: '0x94ce59a1b2c3d4e5:0xe3b0c44298fc1c14',
      coordinates: '-23.5617, -46.6559',
      secondaryCategories: 'Cafeteria, Confeitaria',
      rating: '4.6',
      reviewCount: '128',
    });
  });

  it('claimed: "Unknown" when the page does not say, never "No"', () => {
    const claimedOf = (claimed?: boolean) =>
      buildAuditFields({ ...fixturePlace(), claimed }).find((f) => f.id === 'claimed');
    // The calibrated parser map has no path for it, so the fixture place has no value.
    expect(fixturePlace().claimed).toBeUndefined();
    expect(claimedOf()).toMatchObject({ value: undefined, missingLabel: 'Unknown' });
    expect(claimedOf(true)?.value).toBe('Yes');
    expect(claimedOf(false)?.value).toBe('No');
  });

  it('marks missing fields and derives the CID from the feature id', () => {
    const { cid: _cid, ...rest } = fixturePlace();
    const fields = buildAuditFields({ ...rest, placeId: undefined, website: undefined });
    const byId = Object.fromEntries(fields.map((f) => [f.id, f]));
    expect(byId.placeId?.value).toBeUndefined();
    expect(byId.website?.value).toBeUndefined();
    expect(byId.cid?.value).toBe('16406829232824261652');
  });

  it('builds links and explains unavailable ones', () => {
    const links = Object.fromEntries(buildAuditLinks(fixturePlace()).map((l) => [l.id, l]));
    expect(links.writeReview?.href).toBe(
      'https://search.google.com/local/writereview?placeid=ChIJSyntheticPadariaLua0001',
    );
    expect(links.posts?.href).toBe('https://www.google.com/search?kgmid=%2Fg%2F11synthetic01');
    expect(links.mapsCid?.href).toBe('https://maps.google.com/?cid=16406829232824261652');

    const bare = buildAuditLinks({ name: 'X', primaryCategory: 'Y', categories: ['Y'] });
    expect(bare.every((l) => l.href === undefined && l.missing)).toBe(true);
  });

  it('only links http(s) websites', () => {
    expect(safeHttpUrl('javascript:alert(1)')).toBeUndefined();
    expect(safeHttpUrl('example.com')).toBeUndefined();
    expect(safeHttpUrl('https://example.com/a')).toBe('https://example.com/a');
  });

  it('scores the completeness checklist', () => {
    const full = buildChecklist({ ...fixturePlace(), claimed: true });
    expect(full.every((c) => c.status === 'pass')).toBe(true);
    // Without a claimed value (the normal case today) that check is unknown, not failed.
    expect(buildChecklist(fixturePlace()).find((c) => c.id === 'claimed')?.status).toBe('unknown');

    const sparse = buildChecklist({
      name: 'X',
      primaryCategory: 'Y',
      categories: ['Y'],
      reviewCount: 3,
    });
    const status = Object.fromEntries(sparse.map((c) => [c.id, c.status]));
    expect(status).toEqual({
      website: 'fail',
      phone: 'fail',
      address: 'fail',
      secondary: 'fail',
      reviews: 'fail',
      rating: 'unknown',
      claimed: 'unknown',
    });
  });
});
