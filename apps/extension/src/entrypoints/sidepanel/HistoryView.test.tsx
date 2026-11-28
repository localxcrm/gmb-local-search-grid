// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHistoryModule } from '@/lib/background/history-setup';
import { createPageModules } from '@/lib/background/modules';
import { HistoryExportSchema } from '@/lib/history/schema';
import { createModuleClient } from '@/lib/messaging/module-client';
import { createMemoryHistoryStore } from '@/test/history-store-memory';
import { click, mount, settle } from '@/test/react';
import { makeScan } from '@/test/scan-fixture';
import { HistoryView } from './HistoryView';

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

const DAY = 86_400_000;

async function setup() {
  const store = createMemoryHistoryStore();
  await store.putScans([
    makeScan('a', 1 * DAY, [5, 5, 5, 5, 5, 5, 5, 5, 5]),
    makeScan('b', 2 * DAY, [2, 5, 9, 5, null, 5, 5, 5, 'failed']),
  ]);
  const route = createPageModules([createHistoryModule({ store, now: () => 10 * DAY })]);
  const client = createModuleClient(async (m) => route(m));
  const download = vi.fn();
  view = mount(
    <HistoryView
      client={client}
      download={download}
      now={() => 10 * DAY}
      readFile={async (f) => (f as unknown as { body: string }).body}
    />,
  );
  await settle();
  return { store, download };
}

const checkbox = (id: string) =>
  view!.$(`[data-scan="${id}"] input[type="checkbox"]`) as HTMLInputElement;
const button = (text: string, root: ParentNode = view!.container) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) ?? null;

describe('HistoryView', () => {
  it('lists scans newest first and opens one with its metrics', async () => {
    await setup();
    const ids = [...view!.container.querySelectorAll('[data-scan]')].map((li) =>
      li.getAttribute('data-scan'),
    );
    expect(ids).toEqual(['b', 'a']);
    await click(button('Open', view!.$('[data-scan="a"]')!));
    expect(view!.$('[data-testid="history-scan"]')).not.toBeNull();
    expect(view!.$('[data-metric="Avg. rank"]')?.textContent).toBe('5.0');
    expect(view!.$('[data-metric="Top-3 share"]')?.textContent).toBe('0%');
  });

  it('compares two scans with arrows per point and metric deltas', async () => {
    await setup();
    await click(checkbox('a'));
    await click(checkbox('b'));
    await click(button('Compare the two selected'));
    const cmp = view!.$('[data-testid="comparison"]')!;
    expect(cmp).not.toBeNull();
    // a → b: cell 0 went 5 → 2 (up), cell 2 5 → 9 (down), cell 4 5 → not found (down).
    expect(cmp.textContent).toContain('1 points up');
    expect(cmp.textContent).toContain('2 points down');
    const pin = (key: string) => cmp.querySelector(`[data-pin="${key}"]`);
    expect(pin('0:0')?.textContent).toContain('↑');
    expect(pin('0:2')?.textContent).toContain('↓');
    expect(pin('2:2')?.getAttribute('data-tone')).toBe('grey');
    const metrics = view!.$('[data-testid="compare-metrics"]')!.textContent!;
    expect(metrics).toContain('Avg. rank: 5.0 →');
    expect(metrics).toContain('Top-3 share: 0% → 13% (+13 pp)');
  });

  it('shows a timeline with three or more scans of the same business and keyword', async () => {
    const { store } = await setup();
    expect(view!.$('[data-testid="timeline"]')).toBeNull();
    view!.unmount();
    view = null;
    await store.putScans([makeScan('c', 3 * DAY, [1, 1, 1, 1, 1, 1, 1, 1, 1])]);
    const route = createPageModules([createHistoryModule({ store, now: () => 0 })]);
    view = mount(
      <HistoryView client={createModuleClient(async (m) => route(m))} download={() => undefined} />,
    );
    await settle();
    const rows = [...view.container.querySelectorAll('[data-timeline-row]')].map((r) =>
      r.getAttribute('data-timeline-row'),
    );
    expect(rows).toEqual(['a', 'b', 'c']);
  });

  it('deletes after a confirmation', async () => {
    const { store } = await setup();
    await click(button('Delete', view!.$('[data-scan="a"]')!));
    expect(store.scans.has('a')).toBe(true);
    await click(button('Confirm delete', view!.$('[data-scan="a"]')!));
    expect(store.scans.has('a')).toBe(false);
    expect(view!.$('[data-scan="a"]')).toBeNull();
  });

  it('exports a valid versioned file and imports it back', async () => {
    const { store, download } = await setup();
    await click(button('Export all (JSON)'));
    expect(download).toHaveBeenCalledTimes(1);
    const [name, text] = download.mock.calls[0]!;
    expect(name).toMatch(/^gbp-history-\d{4}-\d{2}-\d{2}\.json$/);
    const file = HistoryExportSchema.parse(JSON.parse(text));
    expect(file.scans.map((s) => s.id).sort()).toEqual(['a', 'b']);

    store.scans.clear();
    const input = view!.$('[data-testid="import-input"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [{ body: text }], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(view!.container.textContent).toContain('2 scans imported.');
    expect([...store.scans.keys()].sort()).toEqual(['a', 'b']);
  });

  it('reports an invalid import file', async () => {
    await setup();
    const input = view!.$('[data-testid="import-input"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [{ body: '{nope' }], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(view!.container.textContent).toContain('This file is not valid JSON.');
  });
  it('shows the answer to the last filter chosen, whatever order the answers arrive in', async () => {
    const store = createMemoryHistoryStore();
    await store.putScans([
      makeScan('a', 1 * DAY, [5, 5, 5, 5, 5, 5, 5, 5, 5]),
      makeScan('c', 3 * DAY, [1, 1, 1, 1, 1, 1, 1, 1, 1], { keyword: 'burger' }),
    ]);
    const route = createPageModules([createHistoryModule({ store, now: () => 10 * DAY })]);
    // Once `held` is an array, the answers to history/list wait there to be released.
    let held: Array<() => void> | null = null;
    const client = createModuleClient(async (m) => {
      const answer = await route(m);
      if (held && (m as { type: string }).type === 'history/list') {
        await new Promise<void>((release) => held!.push(release));
      }
      return answer;
    });
    view = mount(<HistoryView client={client} download={vi.fn()} />);
    await settle();
    const shown = () =>
      [...view!.container.querySelectorAll('[data-scan]')].map((li) =>
        li.getAttribute('data-scan'),
      );
    expect(shown()).toEqual(['c', 'a']);

    held = [];
    const select = view.$<HTMLSelectElement>('select[name="keywordFilter"]')!;
    const choose = async (value: string) => {
      await act(async () => {
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await settle();
    };
    const burger = [...select.options].find((o) => o.textContent?.includes('burger'))!.value;
    await choose(burger);
    await choose('');
    expect(held).toHaveLength(2);
    // The second request (every keyword) is answered first, the first one (burger) after it.
    await act(async () => held![1]!());
    await settle();
    await act(async () => held![0]!());
    await settle();
    expect(select.value).toBe('');
    expect(shown()).toEqual(['c', 'a']);
  });
});
