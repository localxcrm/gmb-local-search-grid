// @vitest-environment happy-dom
import type { PlaceDetails } from '@gbp/shared';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MonthlyRatingChart, MonthlyVolumeChart } from '@/components/charts/MonthlyCharts';
import { ImageTool } from '@/components/ai/ImageTool';
import { VisibilityTool } from '@/components/ai/VisibilityTool';
import { createMemoryVisibilityStore } from '@/lib/ai/visibility-store';
import { createAiVisibilityModule } from '@/lib/background/ai-visibility-setup';
import { createMemoryAiHistoryStore } from '@/lib/ai/history';
import { createAiImageModule } from '@/lib/background/ai-image-setup';
import { createAiModule } from '@/lib/background/ai-setup';
import { createPageModules } from '@/lib/background/modules';
import { createModuleClient } from '@/lib/messaging/module-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';
import { click, mount, settle, submit, typeInto } from '@/test/react';
import { AiView } from './AiView';
import { LocalScanView } from './LocalScanView';

let view: ReturnType<typeof mount> | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

const PLACE = {
  name: 'Padaria Lua',
  primaryCategory: 'Bakery',
  categories: ['Bakery', 'Café'],
  cid: '2',
  lat: 0.01,
  lng: 0,
} as PlaceDetails;
const vaultWith = (...providers: string[]): VaultStatus => ({
  pinEnabled: false,
  locked: false,
  failedAttempts: 0,
  lockedOutUntil: null,
  configured: providers.map((provider) => ({ provider })) as VaultStatus['configured'],
});
const buttonByText = (text: string) =>
  [...(view?.container.querySelectorAll('button') ?? [])].find((b) => b.textContent === text) ??
  null;

function setupAi(configured: string[], text = 'Hello from the model') {
  const generate = vi.fn(
    async (_provider: 'openai' | 'anthropic', _input: { system: string; user: string }) => ({
      text,
      model: 'test-model',
      usage: { inputTokens: 1, outputTokens: 1 },
    }),
  );
  let id = 0;
  const module = createAiModule({
    store: createMemoryAiHistoryStore(),
    generate,
    configured: async () => configured,
    now: () => 1_000,
    newId: () => `g${++id}`,
  });
  const route = createPageModules([module]);
  return { generate, client: createModuleClient(async (m) => route(m)) };
}

describe('AiView', () => {
  it('explains that a key is needed when none is configured', async () => {
    const s = setupAi([]);
    view = mount(
      <AiView
        place={PLACE}
        client={s.client}
        vault={vaultWith('dataforseo')}
        openOptions={() => undefined}
        download={() => undefined}
      />,
    );
    await settle();
    expect(view.$('[data-testid=ai-no-key]')?.textContent).toContain('No AI key configured');
    expect(buttonByText('Generate')?.hasAttribute('disabled')).toBe(true);
  });

  it('generates with the first configured provider, shows the count and keeps history', async () => {
    const s = setupAi(['anthropic'], 'x'.repeat(1600));
    const download = vi.fn();
    view = mount(
      <AiView
        place={PLACE}
        client={s.client}
        vault={vaultWith('anthropic')}
        openOptions={() => undefined}
        download={download}
        now={() => Date.UTC(2026, 10, 18)}
      />,
    );
    await settle();
    expect(view.$<HTMLInputElement>('input[name=name]')?.value).toBe('Padaria Lua');
    expect(view.$<HTMLInputElement>('input[name=categories]')?.value).toBe('Bakery, Café');
    await submit(view.$('form'));
    expect(s.generate).toHaveBeenCalledWith(
      'anthropic',
      expect.objectContaining({ maxTokens: 900 }),
    );
    expect(view.$('[data-testid=ai-chars]')?.textContent).toBe('1500/1500 characters');
    expect(view.$('[data-testid=ai-output]')?.textContent).toContain('was cut');
    expect(view.$('[data-testid=ai-output] button')?.getAttribute('aria-label')).toMatch(/^Copy /);
    expect(view.$('[data-testid=ai-history]')?.children).toHaveLength(1);

    await click(buttonByText('Export JSON'));
    const [name, text] = download.mock.calls[0] as [string, string];
    expect(name).toBe('ai-generations-2026-11-18.json');
    expect(JSON.parse(text).generations).toHaveLength(1);
  });

  it('starts a review reply from a review handed over by Review Audit', async () => {
    const s = setupAi(['openai']);
    view = mount(
      <AiView
        place={PLACE}
        client={s.client}
        vault={vaultWith('openai')}
        openOptions={() => undefined}
        download={() => undefined}
        seed={{ text: 'Atendimento lento', rating: 1, nonce: 1 }}
      />,
    );
    await settle();
    expect(view.$<HTMLSelectElement>('select[name=kind]')?.value).toBe('review_reply');
    expect(view.$<HTMLSelectElement>('select[name=tone]')?.value).toBe('apologetic');
    expect(view.$<HTMLTextAreaElement>('textarea[name=review]')?.value).toBe('Atendimento lento');
    await submit(view.$('form'));
    const prompt = s.generate.mock.calls[0]![1];
    expect(prompt.user).toContain('<untrusted_data source="customer_review"');
    expect(prompt.user).toContain('Atendimento lento');
  });

  it('follows the tab to another business, keeping edits while the same one stays open', async () => {
    const s = setupAi(['openai']);
    const render = (place: PlaceDetails) => (
      <AiView
        place={place}
        client={s.client}
        vault={vaultWith('openai')}
        openOptions={() => undefined}
        download={() => undefined}
      />
    );
    view = mount(render(PLACE));
    await settle();
    const field = (name: string) => view!.$<HTMLInputElement>(`input[name=${name}]`);
    await typeInto(field('name'), 'Padaria Lua Centro');
    await typeInto(field('city'), 'Lisboa');
    // The same profile read again (a new object): nothing typed is lost.
    view.rerender(render({ ...PLACE }));
    await settle();
    expect(field('name')?.value).toBe('Padaria Lua Centro');
    expect(field('city')?.value).toBe('Lisboa');

    view.rerender(
      render({ name: 'Oficina Sol', primaryCategory: 'Car repair', categories: ['Car repair'] }),
    );
    await settle();
    expect(field('name')?.value).toBe('Oficina Sol');
    expect(field('categories')?.value).toBe('Car repair');
    expect(field('city')?.value).toBe('');
    await submit(view.$('form'));
    const prompt = s.generate.mock.calls[0]![1];
    expect(prompt.user).toContain('Oficina Sol');
    expect(prompt.user).not.toContain('Padaria Lua');
    expect(prompt.user).not.toContain('Lisboa');
  });
});

describe('LocalScanView', () => {
  const places = [
    {
      name: 'Padaria Sol',
      primaryCategory: 'Bakery',
      categories: ['Bakery', 'Café'],
      cid: '1',
      lat: 0,
      lng: 0,
      website: 'https://sol.example',
      rating: 4.6,
      reviewCount: 120,
    },
    {
      name: 'Padaria Lua',
      primaryCategory: 'Bakery',
      categories: ['Bakery'],
      cid: '2',
      lat: 0.01,
      lng: 0,
    },
    {
      name: 'Pão Bom',
      primaryCategory: 'Bakery',
      categories: ['Bakery', 'Café', 'Pastry shop'],
      cid: '3',
      lat: 0,
      lng: 0.01,
      // Sponsored entry: the response carries no website field for it.
      partial: true,
    },
  ] as PlaceDetails[];

  it('lists the loaded results, highlights the target and shows gaps, without export', async () => {
    const s = setupAi([]);
    view = mount(
      <LocalScanView
        places={places}
        url="https://www.google.com/maps/search/bakery/@0,0,14z"
        target={{ ...PLACE, categories: ['Bakery'] }}
        client={s.client}
        vault={vaultWith()}
        openOptions={() => undefined}
        download={() => undefined}
      />,
    );
    await settle();
    expect(view.$('[data-testid=local-scan-count]')?.textContent).toContain('3 results loaded');
    const rows = view.$('[data-testid=local-scan-table]')?.querySelectorAll('tbody tr') ?? [];
    expect(rows).toHaveLength(3);
    expect(rows[1]?.getAttribute('aria-current')).toBe('true');
    const website = (row: Element | undefined) => row?.querySelector('td:last-child')?.textContent;
    expect(website(rows[0])).toBe('Yes');
    expect(website(rows[1])).toBe('No');
    expect(website(rows[2])).toBe('—');
    expect(rows[1]?.textContent).toContain('1.1 km');
    expect(view.$('[data-testid=local-scan-gaps]')?.textContent).toContain('Café');
    // Only the DataForSEO enrichment offers an export, and only once it has a result.
    expect(view.container.textContent).not.toContain('Export');
    expect(view.$('[data-testid=audit-estimate]')?.textContent).toBe(
      '3 task(s) · estimated cost US$ 0.0045',
    );
  });

  it('asks for a Maps search when nothing is loaded', async () => {
    const s = setupAi([]);
    view = mount(
      <LocalScanView
        places={[]}
        url={undefined}
        target={null}
        client={s.client}
        vault={null}
        openOptions={() => undefined}
        download={() => undefined}
      />,
    );
    await settle();
    expect(view.container.textContent).toContain('Search on Google Maps');
  });
});

describe('monthly charts', () => {
  const data = [
    { month: '2026-09', count: 2, avgRating: 4 },
    { month: '2026-10', count: 0, avgRating: null },
    { month: '2026-11', count: 4, avgRating: 4.5 },
  ];

  it('draws one bar per month and reads values on hover', async () => {
    view = mount(<MonthlyVolumeChart data={data} title="Reviews per month" />);
    const paths = [...view.container.querySelectorAll('svg path')].filter((p) =>
      p.getAttribute('d'),
    );
    expect(paths).toHaveLength(2);
    const groups = view.container.querySelectorAll('svg > g');
    await act(async () => {
      groups[2]?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(view.container.querySelector('[aria-live]')?.textContent).toBe('11/26: 4');
  });

  it('breaks the rating line on months without reviews', () => {
    view = mount(<MonthlyRatingChart data={data} title="Average rating" />);
    expect(view.container.querySelectorAll('svg path')).toHaveLength(2);
    expect(view.container.querySelectorAll('svg circle')).toHaveLength(2);
  });
});

describe('AiView: finders and the category shortcut', () => {
  const OTHER = (name: string, categories: string[]): PlaceDetails => ({
    name,
    primaryCategory: categories[0] ?? 'x',
    categories,
  });

  it('opens on the Category Finder, fills competitor categories and lists the suggestions', async () => {
    const s = setupAi(['openai'], 'Pastry shop :: Sells cakes\nBakery :: already used');
    view = mount(
      <AiView
        place={PLACE}
        client={s.client}
        vault={vaultWith('openai')}
        openOptions={() => undefined}
        download={() => undefined}
        preset={{ kind: 'category_finder', nonce: 1 }}
        places={[
          OTHER('A', ['Bakery', 'Pastry shop']),
          OTHER('B', ['Pastry shop', 'Deli']),
          OTHER('Padaria Lua', ['Bakery', 'Café']),
        ]}
      />,
    );
    await settle();
    expect(view.$<HTMLSelectElement>('select[name=kind]')?.value).toBe('category_finder');
    await click(view.$('[data-testid=ai-fill-categories]'));
    // Only category names, most used first, never the profile's own.
    expect(view.$<HTMLInputElement>('input[name=competitor-categories]')?.value).toBe(
      'Pastry shop, Deli',
    );
    await submit(view.$('form'));
    const sent = s.generate.mock.calls[0]?.[1];
    expect(sent?.user).toContain(
      '<untrusted_data source="competitor_categories">\nPastry shop\nDeli',
    );
    expect(sent?.user).not.toContain('Name: A');
    const items = [...(view.$('[data-testid=ai-suggestions]')?.querySelectorAll('li') ?? [])];
    expect(items.map((li) => li.querySelector('.font-semibold')?.textContent)).toEqual([
      'Pastry shop',
    ]);
    expect(view.$('[data-testid=ai-suggestion-notice]')?.textContent).toContain(
      'not the official category list',
    );
  });
});

describe('AiView: image tool', () => {
  function setupImage(configured: string[]) {
    const image = vi.fn(async (input: { model: string }) => ({
      base64: 'aGVsbG8=',
      mime: 'image/jpeg' as const,
      model: input.model,
      usage: { inputTokens: 100, outputTokens: 1000 },
    }));
    const route = createPageModules([
      createAiImageModule({
        image,
        configured: async () => configured,
        model: async () => undefined,
        now: () => 7,
      }),
    ]);
    return { image, client: createModuleClient(async (m) => route(m)) };
  }

  it('is disabled with a clear message when only an Anthropic key is saved', async () => {
    const s = setupImage(['anthropic']);
    view = mount(
      <AiView
        place={PLACE}
        client={s.client}
        vault={vaultWith('anthropic')}
        openOptions={() => undefined}
        download={() => undefined}
      />,
    );
    await settle();
    // The tools are the kit's tab bar, which marks each tab with `data-tab`.
    await click(view.$('[role=tab][data-tab=image]'));
    expect(view.$('[data-testid=ai-image-needs-openai]')?.textContent).toContain(
      'needs an OpenAI key',
    );
    expect(view.$('[data-testid=ai-image-estimate-button]')?.hasAttribute('disabled')).toBe(true);
    expect(s.image).not.toHaveBeenCalled();
  });

  it('shows the cost first, then the picture as a local blob with a download link', async () => {
    const s = setupImage(['openai']);
    const toObjectUrl = vi.fn(() => 'blob:local-image');
    view = mount(
      <ImageTool
        client={s.client}
        profile={{ name: 'Padaria Lua', categories: ['Bakery'] }}
        openAi
        locked={false}
        openOptions={() => undefined}
        toObjectUrl={toObjectUrl}
        revokeObjectUrl={() => undefined}
      />,
    );
    const topic = view.$<HTMLTextAreaElement>('textarea[name=image-topic]');
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(topic, 'Fresh bread');
      topic?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(view.$('[data-testid=ai-image-estimate-button]'));
    expect(view.$('[data-testid=ai-image-estimate]')?.textContent).toContain('About $0.005');
    expect(s.image).not.toHaveBeenCalled();

    await click(view.$('[data-testid=ai-image-confirm]'));
    expect(s.image).toHaveBeenCalledOnce();
    expect(toObjectUrl).toHaveBeenCalledWith('aGVsbG8=', 'image/jpeg');
    const link = view.$<HTMLAnchorElement>('[data-testid=ai-image-download]');
    expect(link?.getAttribute('href')).toBe('blob:local-image');
    expect(link?.getAttribute('download')).toBe('post-image-7.jpg');
    expect(view.$('[data-testid=ai-image-result]')?.textContent).toContain('cost $0.008');
  });
});

describe('AiView: AI visibility tool', () => {
  it('states what is measured, shows the number of calls and the result', async () => {
    const generate = vi.fn(async () => ({
      text: '1. Bob Bakery\n2. Padaria Lua\n3. Pane Nostro',
      model: 'm',
      usage: { inputTokens: 1, outputTokens: 1 },
    }));
    const route = createPageModules([
      createAiVisibilityModule({
        store: createMemoryVisibilityStore(),
        generate,
        configured: async () => ['openai'],
        now: () => 1_000,
        newId: () => 'v1',
      }),
    ]);
    const download = vi.fn();
    view = mount(
      <VisibilityTool
        client={createModuleClient(async (m) => route(m))}
        profileName="Padaria Lua"
        city="Lisbon"
        configured={['openai']}
        locked={false}
        download={download}
        now={() => Date.UTC(2026, 10, 18)}
      />,
    );
    await settle();
    const disclaimer = view.$('[data-testid=ai-visibility-disclaimer]')?.textContent ?? '';
    expect(disclaimer).toContain('through its API, with no web search');
    expect(disclaimer).toContain('not what ChatGPT, AI Mode');
    expect(buttonByText('Check visibility')?.hasAttribute('disabled')).toBe(true);

    await typeInto(view.$<HTMLInputElement>('input[name=visibility-keyword]'), 'bakery');
    expect(view.$('[data-testid=ai-visibility-calls]')?.textContent).toContain('3 API calls');
    await submit(view.$('form'));
    expect(generate).toHaveBeenCalledTimes(3);
    expect(view.$('[data-testid=ai-visibility-overall]')?.textContent).toBe(
      'Named in 3 of 3 answers · average position 2',
    );
    expect(view.$('[data-testid=ai-visibility-competitors]')?.textContent).toContain('Bob Bakery');

    await click(buttonByText('Export JSON'));
    expect(download.mock.calls[0]?.[0]).toBe('ai-visibility-2026-11-18.json');
    expect(String(download.mock.calls[0]?.[1])).toContain('without web search');
  });
});
