import {
  emptyTabState,
  tabIdFromKey,
  tabStateKey,
  TabStateSchema,
  type TabState,
} from '../messaging/panel';
import type { StorageAreaLike } from '../platform';

/** `chrome.storage.session` key listing the ids of the tabs with stored state. */
export const TAB_INDEX_KEY = 'tabs:index';

/**
 * Per-tab state in `chrome.storage.session` (cleared when the browser closes,
 * not readable by content scripts at the default access level). Updates to
 * the same tab are serialized so concurrent messages cannot lose writes.
 *
 * The ids of the stored tabs are kept under `TAB_INDEX_KEY`, so finding them
 * does not mean reading the whole area (reports and other data share it).
 */
export class TabStore {
  private readonly queues = new Map<number, Promise<unknown>>();
  /** In-memory copy of the index; every index write is made from it. */
  private known: Promise<Set<number>> | null = null;

  constructor(
    private readonly area: StorageAreaLike,
    private readonly now: () => number,
  ) {}

  async get(tabId: number): Promise<TabState> {
    const key = tabStateKey(tabId);
    try {
      const items = await this.area.get(key);
      const parsed = TabStateSchema.safeParse(items[key]);
      if (parsed.success) return parsed.data;
    } catch {
      // Fall through to a fresh state.
    }
    return emptyTabState(this.now());
  }

  /** Read-modify-write, serialized per tab. Returns the stored state. */
  update(tabId: number, mutate: (state: TabState) => TabState): Promise<TabState> {
    const previous = this.queues.get(tabId) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(async () => {
        // Without the index the state is still stored (the id is added by a later update).
        const known = await this.loadKnown().catch(() => null);
        const state = mutate(await this.get(tabId));
        const valid = TabStateSchema.parse({ ...state, updatedAt: this.now() });
        const items: Record<string, unknown> = { [tabStateKey(tabId)]: valid };
        const added = known !== null && !known.has(tabId);
        if (added) {
          // New tab: state and index go in the same write.
          known.add(tabId);
          items[TAB_INDEX_KEY] = [...known];
        }
        try {
          await this.area.set(items);
        } catch (err) {
          if (added) known.delete(tabId);
          throw err;
        }
        return valid;
      });
    this.queues.set(tabId, next);
    void next.finally(() => {
      if (this.queues.get(tabId) === next) this.queues.delete(tabId);
    });
    return next;
  }

  async remove(tabId: number): Promise<void> {
    const known = await this.loadKnown().catch(() => null);
    if (known?.delete(tabId)) await this.area.set({ [TAB_INDEX_KEY]: [...known] });
    await this.area.remove(tabStateKey(tabId));
  }

  /** Ids of every tab with stored state. */
  async knownTabIds(): Promise<number[]> {
    return [...(await this.loadKnown())];
  }

  /**
   * The index, read once per service worker run. When the key is missing
   * (state stored by a version without it, or a new browser session) the area
   * is scanned once and the index is written.
   */
  private loadKnown(): Promise<Set<number>> {
    if (this.known) return this.known;
    const loading = (async () => {
      const stored = (await this.area.get(TAB_INDEX_KEY))[TAB_INDEX_KEY];
      if (Array.isArray(stored)) {
        return new Set(stored.filter((id): id is number => Number.isInteger(id) && id >= 0));
      }
      const ids = Object.keys(await this.area.get(null))
        .map(tabIdFromKey)
        .filter((id): id is number => id !== null);
      await this.area.set({ [TAB_INDEX_KEY]: ids });
      return new Set(ids);
    })();
    this.known = loading;
    // A failed read is tried again by the next caller.
    loading.catch(() => {
      if (this.known === loading) this.known = null;
    });
    return loading;
  }
}
