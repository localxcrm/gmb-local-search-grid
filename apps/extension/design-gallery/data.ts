/** Mock data of the gallery. Every business, id and review here is invented. */

export const business = {
  name: 'Harbor Lane Dental',
  primaryCategory: 'Dentist',
  secondaryCategories: ['Cosmetic dentist', 'Emergency dental service', 'Teeth whitening service'],
  rating: 4.7,
  reviewCount: 881,
  claimed: true,
};

export const auditFields: ReadonlyArray<{ label: string; value?: string; plain?: boolean }> = [
  { label: 'Place ID', value: 'ChIJgalleryExample0000000000' },
  { label: 'CID', value: '7284519930461827355' },
  { label: 'KG ID' },
  { label: 'Feature ID', value: '0x89c2590f4e5d3a1b:0x6517c3a2b9d04f1b' },
  { label: 'Coordinates', value: '41.88260, -87.62330' },
  { label: 'Address', value: '120 Harbor Lane, Chicago, IL 60601', plain: true },
];

export const auditLinks: ReadonlyArray<{ label: string; href?: string }> = [
  { label: 'Write a review', href: 'https://example.com/writereview?placeid=gallery' },
  { label: 'Show reviews', href: 'https://example.com/reviews?placeid=gallery' },
  { label: 'Show posts', href: 'https://example.com/posts?cid=7284519930461827355' },
  { label: 'Open by CID', href: 'https://example.com/?cid=7284519930461827355' },
  { label: 'Knowledge panel' },
];

export const auditChecklist: ReadonlyArray<{
  label: string;
  status: 'pass' | 'fail' | 'unknown';
  note?: string;
}> = [
  { label: 'Profile is claimed', status: 'pass' },
  { label: 'Primary category set', status: 'pass' },
  { label: 'At least 2 secondary categories', status: 'pass' },
  { label: 'Website linked', status: 'pass' },
  { label: 'Phone number listed', status: 'pass' },
  { label: 'At least 10 reviews', status: 'pass' },
  { label: 'Rating of 4.0 or more', status: 'pass' },
  { label: 'Posted in the last 30 days', status: 'fail' },
  { label: 'Opening hours listed', status: 'unknown', note: 'not available yet' },
];

/** A 7 x 7 scan, row by row. `null` = not in the top 20. */
export const gridRanks: ReadonlyArray<ReadonlyArray<number | null>> = [
  [14, 11, 8, 6, 7, 12, 18],
  [12, 7, 4, 3, 4, 9, 15],
  [9, 4, 2, 1, 2, 6, 13],
  [8, 3, 1, 1, 1, 5, 11],
  [10, 5, 2, 1, 3, 8, 16],
  [15, 9, 6, 4, 7, 13, null],
  [null, 16, 12, 9, 14, null, null],
];

export const competitors: ReadonlyArray<{
  name: string;
  avgRank: number;
  top3: number;
  found: number;
  own?: boolean;
}> = [
  { name: 'Harbor Lane Dental', avgRank: 6.9, top3: 27, found: 45, own: true },
  { name: 'Northgate Family Dentistry', avgRank: 5.2, top3: 35, found: 49 },
  { name: 'Bright Arch Dental Studio', avgRank: 7.8, top3: 18, found: 47 },
  { name: 'Old Mill Smiles', avgRank: 9.4, top3: 12, found: 44 },
  { name: 'Lakeside Dental Care', avgRank: 11.1, top3: 6, found: 41 },
  { name: 'Cedar Court Orthodontics', avgRank: 13.6, top3: 2, found: 33 },
];

export const ratingBreakdown: ReadonlyArray<{ stars: number; count: number }> = [
  { stars: 5, count: 668 },
  { stars: 4, count: 131 },
  { stars: 3, count: 38 },
  { stars: 2, count: 17 },
  { stars: 1, count: 27 },
];

export const reviews: ReadonlyArray<{
  id: string;
  rating: number;
  when: string;
  text: string;
  replied: boolean;
}> = [
  {
    id: 'r1',
    rating: 5,
    when: '3 days ago',
    text: 'Booked a cleaning on short notice and was seen on time. The hygienist explained every step and the front desk sorted my insurance without a single call from me.',
    replied: true,
  },
  {
    id: 'r2',
    rating: 2,
    when: '1 week ago',
    text: 'Waited forty minutes past my appointment and nobody said why. The treatment itself was fine.',
    replied: false,
  },
  {
    id: 'r3',
    rating: 5,
    when: '2 weeks ago',
    text: 'Emergency visit for a chipped tooth, fixed the same afternoon.',
    replied: false,
  },
  {
    id: 'r4',
    rating: 4,
    when: '3 weeks ago',
    text: 'Friendly team and a clear quote before the whitening. Parking nearby is hard to find on weekdays.',
    replied: true,
  },
];

export const providers: ReadonlyArray<{
  id: string;
  name: string;
  use: string;
  state: 'connected' | 'missing' | 'rejected';
}> = [
  { id: 'dataforseo', name: 'DataForSEO', use: 'Geogrid, audits, Local Scan', state: 'connected' },
  { id: 'openai', name: 'OpenAI', use: 'AI texts and images', state: 'rejected' },
  { id: 'anthropic', name: 'Anthropic', use: 'AI texts', state: 'missing' },
];

export const NON_AFFILIATION =
  'Not affiliated with, endorsed or sponsored by Google LLC. Google Maps is a trademark of Google LLC.';
