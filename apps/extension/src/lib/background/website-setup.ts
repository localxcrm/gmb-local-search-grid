import type { MessageResponse } from '@gbp/shared';
import { selectProvider } from '../ai/prompt';
import { PROVIDER_HOSTS } from '../byok/provider-meta';
import { errorCode } from '../geogrid/errors';
import type { LlmProvider } from '../messaging/ai-messages';
import {
  MAX_INNER_PAGES,
  WebsiteRequestSchema,
  type MetaSuggestion,
  type WebsiteAudit,
  type WebsitePage,
  type WebsiteRequest,
} from '../messaging/website-messages';
import type { GenerateInput, GenerateOutput } from '../providers/llm';
import { runWebsiteChecks, type AuditedPage } from '../website/checks';
import { SiteUrlError, isHostIn, parseSiteUrl, sitePermissionOrigins } from '../website/guard';
import { extractPage, type PageFacts } from '../website/html';
import { buildMetaPrompt, parseMetaSuggestion } from '../website/meta-prompt';
import { buildWebsiteExport, type WebsiteAuditStore } from '../website/store';
import { definePageModule } from './modules';
import { SiteFetchError, type SiteFetcher } from './website-fetch';

export interface WebsiteSetupDeps {
  store: WebsiteAuditStore;
  /** Guarded fetch of one page of the site (see website-fetch.ts). */
  fetchPage: SiteFetcher;
  /** Hosts never audited (our API and panel, the BYOK providers). */
  blockedHosts?: readonly string[];
  /** Gives the site's optional host permission back once the audit is over. */
  releaseSite?: (originPatterns: string[]) => Promise<void>;
  /** byok.generate, for the optional title / description suggestion. */
  generate: (provider: LlmProvider, input: GenerateInput) => Promise<GenerateOutput>;
  /** Providers with a saved key (vault status, no secret). */
  configured: () => Promise<string[]>;
  now: () => number;
  newId: () => string;
}

function ok<T>(data: T): MessageResponse<T> {
  return { ok: true, data };
}

const INNER_PAGE =
  /(contact|contato|contacto|kontakt|fale-?conosco|about|sobre|quem-?somos|nosotros|location|localiza|onde-?estamos|find-?us|visit)/i;

/** Up to two same-site pages that usually carry the address and the phone. */
export function innerPageUrls(facts: PageFacts, homeUrl: string, max = MAX_INNER_PAGES): string[] {
  let home: URL;
  try {
    home = new URL(homeUrl);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const link of facts.links) {
    if (out.length >= max) break;
    let url: URL;
    try {
      url = new URL(link.href, home);
    } catch {
      continue;
    }
    if (url.origin !== home.origin) continue;
    url.hash = '';
    if (url.pathname === home.pathname && url.search === home.search) continue;
    if (/\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|mp4)$/i.test(url.pathname)) continue;
    if (!INNER_PAGE.test(url.pathname) && !INNER_PAGE.test(link.text)) continue;
    if (!out.includes(url.href)) out.push(url.href);
  }
  return out;
}

/** One site as the audit asks for it: `https://example.com/*`, no wildcard host. */
const SITE_ORIGIN = /^(?:https?|\*):\/\/([^/*]+)\/\*$/;

/**
 * Site permissions an audit left behind (the worker stopped before giving
 * them back): every granted single-host origin whose host is not in
 * `keepHosts` (the providers and the other fixed hosts, subdomains included).
 * Wildcard hosts and path-scoped patterns (the manifest's own) are never returned.
 */
export function leftoverSiteOrigins(
  grantedOrigins: readonly string[],
  keepHosts: readonly string[],
): string[] {
  return grantedOrigins.filter((origin) => {
    const host = SITE_ORIGIN.exec(origin)?.[1];
    return host !== undefined && !isHostIn(host, keepHosts);
  });
}

/**
 * `website/*` routes. Only the website
 * of the profile is fetched, straight from the service worker; nothing goes
 * through our API and nothing from the page is executed.
 */
export function createWebsiteModule(deps: WebsiteSetupDeps) {
  // The providers are refused even when the caller forgot to list them.
  const blocked = [...(deps.blockedHosts ?? []), ...Object.values(PROVIDER_HOSTS)];

  async function run(
    msg: Extract<WebsiteRequest, { type: 'website/run' }>,
  ): Promise<MessageResponse<unknown>> {
    let site: URL;
    try {
      site = parseSiteUrl(msg.url, blocked);
    } catch (err) {
      return { ok: false, error: err instanceof SiteUrlError ? err.code : 'invalid_url' };
    }
    try {
      const home = await deps.fetchPage(site.href);
      const homeFacts = extractPage(home.html);
      const audited: AuditedPage[] = [
        { url: home.url, facts: homeFacts, xRobotsTag: home.xRobotsTag },
      ];
      const pages: WebsitePage[] = [{ url: home.url, status: 'ok', bytes: home.bytes }];
      if (msg.includeInner) {
        // One page after the other; a page that cannot be read is skipped, not fatal.
        for (const url of innerPageUrls(homeFacts, home.url)) {
          try {
            const page = await deps.fetchPage(url);
            audited.push({ url: page.url, facts: extractPage(page.html) });
            pages.push({ url: page.url, status: 'ok', bytes: page.bytes });
          } catch (err) {
            pages.push({ url, status: 'skipped', reason: errorCode(err), bytes: 0 });
          }
        }
      }
      const result = runWebsiteChecks(msg.profile, audited);
      const audit: WebsiteAudit = {
        id: deps.newId(),
        createdAt: deps.now(),
        url: site.href,
        finalUrl: home.url,
        pages,
        profile: msg.profile,
        ...result,
      };
      await deps.store.add(audit);
      return ok(audit);
    } catch (err) {
      return { ok: false, error: err instanceof SiteFetchError ? err.code : errorCode(err) };
    } finally {
      // Access to the site is only kept while the audit runs. A blocked twin
      // (a provider host) is never in the list: its permission is not ours to remove.
      const origins = sitePermissionOrigins(site, blocked);
      if (origins.length > 0) await deps.releaseSite?.(origins).catch(() => undefined);
    }
  }

  async function suggestMeta(
    msg: Extract<WebsiteRequest, { type: 'website/suggest-meta' }>,
  ): Promise<MessageResponse<unknown>> {
    const audit = await deps.store.get(msg.id);
    if (!audit) return { ok: false, error: 'not_found' };
    const choice = selectProvider(await deps.configured(), msg.provider);
    if (!choice.ok) return { ok: false, error: choice.error };
    const out = await deps.generate(choice.provider, buildMetaPrompt(audit));
    const parsed = parseMetaSuggestion(out.text);
    if (!parsed) return { ok: false, error: 'empty_output' };
    const suggestion: MetaSuggestion = {
      ...parsed,
      provider: choice.provider,
      model: out.model.slice(0, 100),
    };
    return ok(suggestion);
  }

  async function handle(msg: WebsiteRequest): Promise<MessageResponse<unknown>> {
    try {
      switch (msg.type) {
        case 'website/run':
          return await run(msg);
        case 'website/list':
          return ok(await deps.store.list());
        case 'website/delete':
          await deps.store.delete(msg.id);
          return ok(null);
        case 'website/clear':
          await deps.store.clear();
          return ok(null);
        case 'website/export': {
          const audit = await deps.store.get(msg.id);
          if (!audit) return { ok: false, error: 'not_found' };
          return ok(buildWebsiteExport(audit, deps.now()));
        }
        case 'website/suggest-meta':
          return await suggestMeta(msg);
      }
    } catch (err) {
      return { ok: false, error: errorCode(err) };
    }
  }

  return definePageModule({ prefix: 'website/', schema: WebsiteRequestSchema, handle });
}
