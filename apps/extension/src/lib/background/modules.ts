import type { MessageResponse } from '@gbp/shared';
import type { z } from 'zod';

/**
 * Dispatch of the page routes that live outside the core router: each module
 * owns a type prefix (`geogrid/`, `history/`, ...) and a Zod schema. A
 * message whose prefix matches but whose shape does not is refused.
 */
export interface PageModule<S extends z.ZodType> {
  prefix: string;
  schema: S;
  handle: (msg: z.infer<S>) => Promise<MessageResponse<unknown>>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyModule = PageModule<any>;

export function definePageModule<S extends z.ZodType>(module: PageModule<S>): PageModule<S> {
  return module;
}

export function createPageModules(modules: readonly AnyModule[]) {
  return function handlePageModule(raw: unknown): Promise<MessageResponse<unknown>> | null {
    const type =
      typeof raw === 'object' && raw !== null ? (raw as { type?: unknown }).type : undefined;
    if (typeof type !== 'string') return null;
    const module = modules.find((m) => type.startsWith(m.prefix));
    if (!module) return null;
    const parsed = module.schema.safeParse(raw);
    if (!parsed.success) return Promise.resolve({ ok: false, error: 'invalid_message' });
    return module.handle(parsed.data);
  };
}
