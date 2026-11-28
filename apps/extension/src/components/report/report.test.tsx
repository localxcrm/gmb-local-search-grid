// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { compareScans } from '@/lib/history/compare';
import { ReportPayloadSchema } from '@/lib/messaging/report-messages';
import { docFromAudit, docFromEntry, scanFromRecord, type ReportDoc } from '@/lib/report/model';
import { mount } from '@/test/react';
import {
  REPORT_NOW,
  REPORT_PLACE,
  REPORT_SCAN,
  REPORT_SCAN_LATER,
  REPORT_VISIBILITY,
  REPORT_WEBSITE,
  makeAuditJob,
  makeReviews,
  reportPayloads,
} from '@/test/report-fixtures';
import { buildReviewsData } from '@/lib/report/model';
import { GeogridFigure, planMapFrame, type MapSnapshot } from './GeogridFigure';
import { scanPins } from './GeogridSections';
import { ReportDocument, defaultPaper, pageCss } from './ReportDocument';
import { fallbackAttribution, plainAttribution } from './capture-map';

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

const NO_HEADER = { author: '', contact: '' };
const payloads = reportPayloads();
const fromPayload = (type: keyof typeof payloads): ReportDoc =>
  docFromEntry({
    createdAt: REPORT_NOW,
    expiresAt: REPORT_NOW + 1,
    payload: ReportPayloadSchema.parse(payloads[type]),
  });

function render(doc: ReportDoc, props: Partial<Parameters<typeof ReportDocument>[0]> = {}) {
  view = mount(
    <ReportDocument doc={doc} header={NO_HEADER} paper="letter" now={REPORT_NOW} {...props} />,
  );
  return view;
}
const text = () => view!.container.textContent ?? '';
const test = (id: string) => view!.$(`[data-testid="${id}"]`);

describe('report document', () => {
  it('prints the business, its address, the kind of report and the date at the top', () => {
    render(fromPayload('basic_audit'));
    expect(test('report-business')?.textContent).toBe('Padaria Lua');
    expect(test('report-address')?.textContent).toBe(REPORT_PLACE.address);
    expect(test('report-type')?.textContent).toBe('Basic Audit');
    expect(test('report-date')?.textContent).toBe('November 18, 2026');
    // No agency header unless one is set in the options.
    expect(test('report-author')).toBeNull();
    expect(test('report-contact')).toBeNull();
  });

  it('prints the agency header when one is set', () => {
    render(fromPayload('basic_audit'), {
      header: { author: 'Lua Local SEO', contact: 'hello@lualocal.example' },
    });
    expect(test('report-author')?.textContent).toBe('Lua Local SEO');
    expect(test('report-contact')?.textContent).toBe('hello@lualocal.example');
    expect(test('report-footer')?.textContent).toContain('Prepared by Lua Local SEO');
  });

  it('always ends with the non-affiliation notice', () => {
    for (const type of Object.keys(payloads) as Array<keyof typeof payloads>) {
      render(fromPayload(type));
      expect(test('report-non-affiliation')?.textContent, type).toContain(
        'Not affiliated with, endorsed or sponsored by Google LLC',
      );
      view!.unmount();
      view = null;
    }
  });

  it('sets the paper size, 12 mm margins and a page footer through @page', () => {
    expect(pageCss('letter')).toContain('size: letter');
    expect(pageCss('a4')).toContain('size: A4');
    const css = pageCss('letter');
    expect(css).toContain('margin: 12mm 12mm 15mm');
    expect(css).toContain('@bottom-right');
    expect(css).toContain('counter(page)');
    expect(css).toContain('counter(pages)');
    expect(css).toContain('"Not affiliated with, endorsed or sponsored by Google LLC."');
    render(fromPayload('basic_audit'), { paper: 'a4' });
    expect(view!.$('style')?.textContent).toContain('size: A4');
    expect(defaultPaper('en-US')).toBe('letter');
    expect(defaultPaper('en-CA')).toBe('letter');
    expect(defaultPaper('pt-BR')).toBe('a4');
    expect(defaultPaper('en-GB')).toBe('a4');
    expect(defaultPaper(undefined)).toBe('a4');
  });

  it('keeps short sections whole and lets long tables run over pages with their header', () => {
    render(fromPayload('geogrid'));
    const points = test('report-points')!;
    expect(points.className).toContain('report-flow');
    expect(points.className).not.toContain('report-section');
    expect(points.querySelector('table.report-table thead th')).not.toBeNull();
    expect(test('report-params')?.className).toContain('report-section');
    expect(test('report-map')?.className).toContain('report-section');
  });
});

describe('Basic Audit report', () => {
  it('prints every field, the links with their address and the checklist', () => {
    render(fromPayload('basic_audit'));
    const row = (id: string) => view!.$(`[data-field="${id}"]`)?.textContent ?? '';
    expect(row('name')).toContain('Padaria Lua');
    expect(row('primaryCategory')).toContain('Bakery');
    expect(row('secondaryCategories')).toContain('Coffee shop');
    expect(row('placeId')).toContain('ChIJSyntheticPadariaLua0001');
    expect(row('cid')).toContain('16406829232824261652');
    expect(row('kgId')).toContain('/g/11synthetic01');
    expect(row('featureId')).toContain('0x94ce59c8da0aa315');
    expect(row('coordinates')).toContain('-23.5617, -46.6559');
    expect(row('claimed')).toContain('Unknown');
    expect(row('phone')).toContain('+55 11 5555-0100');
    expect(row('website')).toContain('https://padarialua.example/');
    expect(row('rating')).toContain('4.6');
    expect(row('reviewCount')).toContain('128');
    expect(view!.container.querySelectorAll('[data-field]')).toHaveLength(14);
    expect(text()).toContain('Source: network');

    // Links are printed with their address, so the paper copy keeps them.
    const reviews = view!.$('[data-link="reviews"]')!;
    expect(reviews.querySelector('a')?.getAttribute('href')).toContain(
      'ChIJSyntheticPadariaLua0001',
    );
    expect(reviews.querySelector('.report-url')?.textContent).toContain('https://');
    expect(view!.container.querySelectorAll('[data-link]')).toHaveLength(4);

    expect(test('report-audit-score')?.textContent).toBe('6 of 7 checks passed');
    const claimed = view!.$('[data-check="claimed"]')!;
    expect(claimed.getAttribute('data-status')).toBe('unknown');
    // A symbol and a word, not a color.
    expect(claimed.textContent).toContain('?');
    expect(claimed.textContent).toContain('unknown');
  });

  it('says what the page did not provide', () => {
    const { placeId: _p, phone: _ph, ...rest } = REPORT_PLACE;
    render({
      kind: 'basic_audit',
      business: { name: rest.name },
      createdAt: REPORT_NOW,
      place: rest,
    });
    expect(view!.$('[data-field="placeId"]')?.textContent).toContain('Not found on this page');
    expect(view!.$('[data-link="writeReview"]')?.textContent).toContain('Needs Place ID');
    expect(view!.$('[data-check="phone"]')?.textContent).toContain('✗');
    // No address known: the header simply has no address line.
    expect(test('report-address')).toBeNull();
  });
});

describe('Geogrid report', () => {
  const doc: ReportDoc = {
    kind: 'geogrid',
    business: { name: 'Joe Pizza' },
    createdAt: REPORT_SCAN.createdAt,
    scan: scanFromRecord(REPORT_SCAN),
  };

  it('prints the metrics, the settings with the radius, the cost and every point', () => {
    render(doc);
    const stat = (id: string) => view!.$(`[data-stat="${id}"]`)?.textContent ?? '';
    // Done: 1,2,4,12,null,3,3,25 with a depth of 20: 25 counts as not found, like null.
    // Found 6: (1+2+4+12+3+3)/6 = 4.2; with 21 for the two misses: 67/8 = 8.4.
    expect(stat('arp')).toContain('4.2');
    expect(stat('atrp')).toContain('8.4');
    expect(stat('solv')).toContain('50%');
    expect(text()).toContain('Found in 6 of 8 points (top 20)');
    expect(text()).toContain('1 points had no result');

    const params = test('report-params')!;
    const param = (id: string) => params.querySelector(`[data-row="${id}"]`)?.textContent ?? '';
    expect(param('keyword')).toContain('pizza');
    expect(param('grid')).toContain('3×3 (9 points)');
    expect(param('radius')).toContain('0.5 mi · points every 0.5 mi · covers 1 × 1 mi');
    expect(param('mode')).toContain('Live');
    expect(param('search')).toContain('zoom 15z · language en · Desktop · top 20 results');
    expect(param('cost')).toContain('Estimated: US$ 0.0180');
    expect(param('cost')).toContain('Real cost (DataForSEO): US$ 0.0180');

    const rows = test('report-points')!.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(9);
    expect(view!.$('[data-point="0:0"]')?.textContent).toContain('#1');
    expect(view!.$('[data-point="0:0"]')?.textContent).toContain('#1 Rival One');
    expect(view!.$('[data-point="0:0"]')?.textContent).toContain('#3 Joe Pizza (this business)');
    expect(view!.$('[data-point="1:1"]')?.textContent).toContain('not in the top 20');
    expect(view!.$('[data-point="1:2"]')?.textContent).toContain('no result');

    const competitors = test('report-competitors')!.textContent!;
    expect(competitors).toContain('Rival One');
    expect(competitors).toContain('Rival Two');
    expect(competitors).not.toContain('Joe Pizza');
    expect(test('report-incomplete')).toBeNull();
  });

  it('draws the grid as SVG pins that differ by shape, not only by color', () => {
    render(doc);
    const grid = test('report-grid')!;
    expect(grid.tagName.toLowerCase()).toBe('svg');
    const tones = [...grid.querySelectorAll('[data-pin]')].map((g) => g.getAttribute('data-tone'));
    expect(tones).toEqual([
      'green',
      'green',
      'yellow',
      'orange',
      'red',
      'grey',
      'green',
      'green',
      'red',
    ]);
    const shapeOf = (key: string) =>
      [...grid.querySelector(`[data-pin="${key}"]`)!.children]
        .filter((el) => el.tagName.toLowerCase() !== 'text')
        .map((el) =>
          [
            el.tagName.toLowerCase(),
            el.getAttribute('stroke-dasharray') ? 'dashed' : 'solid',
            el.getAttribute('stroke-width'),
          ].join(':'),
        );
    // 1–3: two rings. 4–10: one circle. 11–20: dashed rounded square. 21+: heavy square.
    expect(shapeOf('0:0')).toEqual(['circle:solid:1.4', 'circle:solid:1.4']);
    expect(shapeOf('0:2')).toEqual(['circle:solid:1.4']);
    expect(shapeOf('1:0')).toEqual(['rect:dashed:1.6']);
    expect(shapeOf('1:1')).toEqual(['rect:solid:3']);
    expect(shapeOf('1:2')).toEqual(['circle:dashed:1.4']);
    const shapes = ['0:0', '0:2', '1:0', '1:1', '1:2'].map((k) => shapeOf(k).join('|'));
    expect(new Set(shapes).size).toBe(5);
    // The rank is always written on the pin.
    expect(grid.querySelector('[data-pin="1:0"] text')?.textContent).toBe('12');
    expect(grid.querySelector('[data-pin="1:1"] text')?.textContent).toBe('20+');
    expect(grid.querySelector('[data-pin="1:2"] text')?.textContent).toBe('×');
    expect(test('report-grid-center')).not.toBeNull();
    // No information sits in a CSS background.
    expect(view!.container.innerHTML).not.toMatch(/bg-(green|red|amber|yellow|orange)-/);

    const legend = test('report-legend')!.textContent!;
    for (const label of ['Rank 1–3', '4–10', '11–20', '21 or lower, or not found', 'No result']) {
      expect(legend).toContain(label);
    }
    expect(test('report-map')?.getAttribute('data-basemap')).toBe('no');
    expect(test('report-basemap')).toBeNull();
  });

  it('lays the pins over the base map picture when there is one, with its credit', () => {
    const pins = scanPins(scanFromRecord(REPORT_SCAN).points);
    const snapshot: MapSnapshot = {
      image: 'data:image/png;base64,AAAA',
      width: 720,
      height: 560,
      positions: Object.fromEntries(pins.map((p, i) => [p.key, { x: 100 + i * 60, y: 280 }])),
      marker: { x: 360, y: 280 },
      attribution: 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap',
    };
    view = mount(
      <GeogridFigure
        pins={pins}
        depth={20}
        center={{ lat: 40.71, lng: -73.99 }}
        snapshot={snapshot}
      />,
    );
    expect(test('report-map')?.getAttribute('data-basemap')).toBe('yes');
    expect(test('report-basemap')?.getAttribute('src')).toBe('data:image/png;base64,AAAA');
    expect(test('report-attribution')?.textContent).toBe(
      'OpenFreeMap © OpenMapTiles Data from OpenStreetMap',
    );
    const grid = test('report-grid')!;
    expect(grid.getAttribute('viewBox')).toBe('0 0 720 560');
    expect(grid.querySelector('[data-pin="0:1"]')?.getAttribute('transform')).toBe(
      'translate(160.0 280.0)',
    );
    // Over a picture: no background rectangle and no lat/lng lines.
    expect(grid.querySelectorAll('line')).toHaveLength(0);
  });

  it('frames the whole grid whatever its radius', () => {
    // 20 miles from the center each way.
    const wide = [
      { key: 'nw', lat: 41.0, lng: -74.38 },
      { key: 'se', lat: 40.42, lng: -73.6 },
    ];
    const frame = planMapFrame(wide, { lat: 40.71, lng: -73.99 });
    for (const at of [...Object.values(frame.positions), frame.marker!]) {
      expect(at.x).toBeGreaterThan(20);
      expect(at.x).toBeLessThan(frame.width - 20);
      expect(at.y).toBeGreaterThan(20);
      expect(at.y).toBeLessThan(frame.height - 20);
    }
    expect(frame.lines!.lat.length).toBeGreaterThan(0);
    // The same layout serves a 300 m grid.
    const tight = planMapFrame(
      [
        { key: 'a', lat: 40.7113, lng: -73.9918 },
        { key: 'b', lat: 40.7087, lng: -73.9882 },
      ],
      { lat: 40.71, lng: -73.99 },
    );
    expect(tight.positions.a!.x).toBeLessThan(tight.positions.b!.x);
    expect(tight.positions.a!.y).toBeLessThan(tight.positions.b!.y);
  });

  it('marks a scan that was still running', () => {
    render(fromPayload('geogrid'), {
      doc: {
        ...doc,
        scan: {
          ...doc.scan,
          complete: false,
          points: doc.scan.points.map((p, i) =>
            i === 0 ? { ...p, status: 'pending', rank: null, top3: [] } : p,
          ),
        },
      },
    });
    expect(test('report-incomplete')?.textContent).toContain('not finished');
    expect(view!.$('[data-point="0:0"]')?.textContent).toContain('not answered yet');
    expect(test('report-grid')?.querySelector('[data-pin="0:0"] text')?.textContent).toBe('…');
  });

  it('turns provider credits into plain text', () => {
    expect(
      plainAttribution(
        '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      ),
    ).toBe('OpenFreeMap © OpenMapTiles Data from OpenStreetMap');
    expect(
      fallbackAttribution({ kind: 'public', name: 'OpenFreeMap', host: 'h', styleUrl: 'u' }),
    ).toContain('OpenStreetMap');
    expect(
      fallbackAttribution({ kind: 'own', name: 'PMTiles', host: 'h', tilesUrl: 'u' }),
    ).toContain('OpenStreetMap');
  });
});

describe('Geogrid comparison report', () => {
  it('prints both scans side by side, the later grid with arrows and each point', () => {
    const comparison = compareScans(REPORT_SCAN_LATER, REPORT_SCAN);
    render({
      kind: 'geogrid_compare',
      business: { name: 'Joe Pizza' },
      createdAt: comparison.after.createdAt,
      comparison,
    });
    expect(test('report-type')?.textContent).toBe('Geogrid comparison');
    const metrics = test('report-compare-metrics')!;
    const avg = metrics.querySelector('[data-metric="Avg. rank"]')!.textContent!;
    // Before 25/6 = 4.2, after (1+1+2+15+9+6+3+4)/8 = 5.1: worse by about one position.
    expect(avg).toContain('4.2');
    expect(avg).toContain('5.1');
    expect(avg).toContain('+1.0');
    expect(test('report-compare-summary')?.textContent).toMatch(
      /↑ \d+ points up · ↓ \d+ points down/,
    );

    // Arrows are text on the map, next to the pins.
    const grid = test('report-grid')!;
    expect(grid.querySelector('[data-pin="0:1"]')?.textContent).toContain('↑');
    expect(grid.querySelector('[data-pin="1:0"]')?.textContent).toContain('↓');
    expect(test('report-legend')?.textContent).toContain('↑ better, ↓ worse');

    const row = (key: string) =>
      view!.$(`[data-testid="report-compare-points"] [data-point="${key}"]`)!;
    expect(row('0:1').getAttribute('data-change')).toBe('up');
    expect(row('0:1').textContent).toContain('#2');
    expect(row('0:1').textContent).toContain('#1');
    expect(row('0:1').textContent).toContain('↑ up 1');
    expect(row('1:0').textContent).toContain('↓ down 3');
    // The point that had no result before cannot be compared.
    expect(row('1:2').getAttribute('data-change')).toBe('na');
    expect(test('report-compare-params')?.textContent).toContain('0.5 mi');
  });
});

describe('Review Audit report', () => {
  const reviewsDoc = (count: number): ReportDoc => ({
    kind: 'reviews',
    business: { name: 'Padaria Lua' },
    createdAt: REPORT_NOW,
    data: buildReviewsData(makeReviews(count), REPORT_NOW),
    origin: { source: 'browser' },
  });

  it('prints the metrics, the charts, the star distribution, the terms and the reviews', () => {
    render(reviewsDoc(12));
    const stat = (id: string) => view!.$(`[data-stat="${id}"]`)?.textContent ?? '';
    expect(stat('count')).toContain('12');
    // Ratings 1,2,3,4,5,1,2,3,4,5,1,2: 33/12.
    expect(stat('avg')).toContain('2.75');
    expect(stat('answered')).toContain('33.3%');
    expect(stat('last30')).toContain('12');
    expect(test('report-stars')?.querySelectorAll('[data-star]')).toHaveLength(5);
    expect(view!.$('[data-star="5"]')?.textContent).toContain('2 (17%)');
    // Bars are SVG, kept by a print without background graphics.
    expect(view!.$('[data-star="5"] svg rect')).not.toBeNull();
    expect(test('volume-chart')?.querySelector('svg')).not.toBeNull();
    expect(test('rating-chart')?.querySelector('svg')).not.toBeNull();
    expect(test('report-monthly')?.textContent).toContain('2026-11');
    expect(test('report-terms')?.textContent).toContain('sourdough');
    expect(test('report-origin')?.textContent).toContain('your browser had loaded');

    const items = view!.container.querySelectorAll('[data-review]');
    expect(items).toHaveLength(12);
    const first = items[0]!.textContent!;
    expect(first).toContain('★☆☆☆☆ 1/5');
    expect(first).toContain('~2026-11-18');
    expect(first).toContain('Rating only, no text.');
    expect(first).toContain('Answer of the owner (2026-11-18): Thank you for visit 0');
    expect(items[1]!.textContent).toContain('Great sourdough bread and friendly service, visit 1');
    expect(items[1]!.textContent).toContain('Not answered');
    expect(test('report-review-cut')).toBeNull();
  });

  it('never prints an author name or photo', () => {
    const tainted = makeReviews(6).map((r) => ({
      ...r,
      authorName: 'Maria Real Person',
      authorPhoto: 'https://lh3.example.invalid/photo.jpg',
    }));
    render({
      kind: 'reviews',
      business: { name: 'Padaria Lua' },
      createdAt: REPORT_NOW,
      data: buildReviewsData(tainted, REPORT_NOW),
      origin: { source: 'saved', savedAt: REPORT_NOW },
    });
    const html = view!.container.innerHTML;
    expect(html).not.toContain('Maria Real Person');
    expect(html).not.toContain('photo.jpg');
    // The only picture a report can hold is the base map of a grid.
    expect(view!.container.querySelectorAll('img')).toHaveLength(0);
    expect(text()).toContain('Names and photos of the authors are never read');
    expect(test('report-origin')?.textContent).toContain('saved on this device');
  });

  it('lists the 200 most recent reviews of a larger set and says so', () => {
    render(reviewsDoc(260));
    expect(view!.container.querySelectorAll('[data-review]')).toHaveLength(200);
    expect(test('report-review-cut')?.textContent).toBe(
      'The metrics above cover all 260 reviews. Only the 200 most recent are listed below.',
    );
    expect(view!.$('[data-stat="count"]')?.textContent).toContain('260');
  });

  it('leaves the list out when asked to, keeping the metrics', () => {
    render(reviewsDoc(12), { includeList: false });
    expect(view!.container.querySelectorAll('[data-review]')).toHaveLength(0);
    expect(test('report-review-list')).toBeNull();
    expect(test('report-review-list-off')?.textContent).toContain('left out of this report');
    expect(view!.$('[data-stat="count"]')?.textContent).toContain('12');
    expect(text()).not.toContain('Great sourdough bread and friendly service, visit 1');
  });

  it('prints a DataForSEO audit with its cost', () => {
    render(docFromAudit(makeAuditJob('reviews'), REPORT_NOW));
    expect(test('report-origin')?.textContent).toContain(
      'fetched from DataForSEO with your own key. Estimated US$ 0.0075 · real cost US$ 0.0071',
    );
    expect(view!.container.querySelectorAll('[data-review]')).toHaveLength(12);
  });
});

describe('Post Audit report', () => {
  it('prints the metrics, the buttons used, the chart and the updates', () => {
    render(fromPayload('posts'));
    expect(view!.$('[data-stat="count"]')?.textContent).toContain('6');
    expect(view!.$('[data-stat="link"]')?.textContent).toContain('50%');
    expect(view!.$('[data-stat="media"]')?.textContent).toContain('100%');
    expect(test('report-post-ctas')?.textContent).toBe('Buttons: Order (2)');
    expect(test('volume-chart')?.querySelector('svg')).not.toBeNull();
    const posts = view!.container.querySelectorAll('[data-post]');
    expect(posts).toHaveLength(6);
    expect(posts[0]!.textContent).toContain('2026-11-18');
    expect(posts[0]!.textContent).toContain('Weekly special number 0: fresh croissants');
    expect(posts[0]!.textContent).toContain('Order');
    expect(test('report-posts-comparison')).toBeNull();
  });

  it('adds the comparison with competitors of a DataForSEO audit', () => {
    render(docFromAudit(makeAuditJob('updates'), REPORT_NOW));
    const rows = test('report-posts-comparison')!.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(3);
    expect(rows[0]!.textContent).toContain('★ Padaria Lua');
    expect(rows[1]!.textContent).toContain('Pão Dourado');
    expect(rows[2]!.textContent).toContain('No result');
  });
});

describe('Local Scan report', () => {
  it('prints the results in order, the business marked, distances and category gaps', () => {
    render(fromPayload('local_scan'));
    expect(test('report-local-summary')?.textContent).toContain('3 results of the Maps search');
    expect(test('report-local-summary')?.textContent).toContain('Padaria Lua is #1');
    const rows = test('report-local-table')!.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(3);
    expect(rows[0]!.getAttribute('data-target')).toBe('true');
    expect(rows[0]!.textContent).toContain('★ Padaria Lua');
    expect(rows[0]!.textContent).toContain('Coffee shop');
    expect(rows[1]!.textContent).toContain('Pão Dourado');
    expect(rows[1]!.textContent).toMatch(/\d(\.\d)? km/);
    expect(rows[2]!.textContent).toContain('Yes');
    expect(test('report-local-gaps')?.textContent).toContain(
      'Cake shop: 2 of 2 competitors (100%)',
    );
    expect(test('report-enriched')).toBeNull();
  });

  it('appends the DataForSEO details when the tab showed them', () => {
    const doc = fromPayload('local_scan');
    if (doc.kind !== 'local_scan') throw new Error('fixture');
    render({ ...doc, unit: 'mi', enrichment: makeAuditJob('business_info') });
    expect(test('report-local-table')?.textContent).toMatch(/\d(\.\d)? mi/);
    const enriched = test('report-enriched')!;
    expect(enriched.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(enriched.textContent).toContain('Bakery, Coffee shop');
    expect(text()).toContain('real cost US$ 0.0071');
  });

  it('prints the DataForSEO details on their own too', () => {
    render(docFromAudit(makeAuditJob('business_info'), REPORT_NOW));
    expect(test('report-type')?.textContent).toBe('Local Scan details');
    expect(test('report-enriched')?.querySelectorAll('tbody tr')).toHaveLength(2);
  });
});

describe('Rank check report', () => {
  it('prints the point and the position read there', () => {
    render(fromPayload('teleport'));
    expect(test('report-type')?.textContent).toBe('Rank check');
    expect(test('report-teleport-single')?.textContent).toContain(
      'Position #4 among the first 20 results Maps loaded.',
    );
    expect(test('report-teleport-queue')).toBeNull();
  });
});

describe('Website Audit report', () => {
  it('prints the score, what to fix first and every check by group', () => {
    render({
      kind: 'website',
      business: { name: 'Padaria Lua', address: REPORT_WEBSITE.profile.address },
      createdAt: REPORT_NOW,
      audit: REPORT_WEBSITE,
    });
    expect(test('report-score')?.textContent).toBe('72 / 100');
    const fixes = [...test('report-website-fixes')!.querySelectorAll('[data-fix]')];
    expect(fixes.map((f) => f.getAttribute('data-fix'))).toEqual(['title.city', 'nap.phone']);
    expect(fixes[0]!.textContent).toBe('Mention the city in the page title.');
    for (const group of ['nap', 'relevance', 'hours', 'quality']) {
      expect(view!.$(`table[data-group="${group}"]`), group).not.toBeNull();
    }
    const phone = view!.$('[data-check="nap.phone"]')!;
    expect(phone.getAttribute('data-status')).toBe('warn');
    // Symbol and word for the status, then what the profile and the site say.
    expect(phone.textContent).toContain('!');
    expect(phone.textContent).toContain('partial');
    expect(phone.textContent).toContain('Profile: +55 11 5555-0100');
    expect(phone.textContent).toContain('Site: +55 11 5555-0199');
    expect(phone.textContent).toContain('call-tracking');
    expect(view!.$('[data-check="title.city"]')?.textContent).toContain('✗');
    expect(test('report-website-site')?.textContent).toContain('fresh bread every day');
    expect(test('report-website-site')?.textContent).toContain('(none)');
    expect(test('report-website-profile')?.textContent).toContain('São Paulo');
    expect(text()).toContain('https://padarialua.example/contact (skipped)');
  });
});

describe('AI visibility report', () => {
  it('prints the disclaimer, the result per provider, each answer and who else was named', () => {
    render({
      kind: 'ai_visibility',
      business: { name: 'Padaria Lua' },
      createdAt: REPORT_NOW,
      check: REPORT_VISIBILITY,
    });
    expect(test('report-visibility-disclaimer')?.textContent).toContain('with no web search');
    expect(test('report-visibility-summary')?.textContent).toContain('bakery');
    expect(test('report-visibility-summary')?.textContent).toContain(
      'Named in 1 of 2 answers · average position 3',
    );
    const provider = view!.$('[data-provider="openai"]')!;
    expect(provider.textContent).toContain('gpt-4o-mini');
    expect(provider.textContent).toContain('#3');
    expect(provider.textContent).toContain('–');
    const competitors = test('report-visibility-competitors')!;
    expect(competitors.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(competitors.textContent).toContain('Pão Dourado');
    expect(competitors.textContent).toContain('2/2');
    expect(text()).toContain('1. Pão Dourado · 2. Forno Velho · 3. Padaria Lua');
  });
});
