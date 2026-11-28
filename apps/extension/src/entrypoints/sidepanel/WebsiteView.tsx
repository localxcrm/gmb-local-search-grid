import type { PlaceDetails } from '@gbp/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CopyButton } from '@/components/CopyButton';
import { Notice, moduleErrorText } from '@/components/geogrid/common';
import { PdfReportButton } from '@/components/report/PdfReportButton';
import {
  Badge,
  Button,
  CheckList,
  Checkbox,
  Field,
  GlassCard,
  Icon,
  Input,
  List,
  ListItem,
  Section,
  Stat,
  StatGrid,
  cx,
  type BadgeTone,
  type IconName,
} from '@/components/ui';
import { API_BASE } from '@/lib/background/api-base';
import { hasMessage, t } from '@/lib/i18n';
import { LLM_PROVIDERS } from '@/lib/messaging/ai-messages';
import { ModuleError, type ModuleClient } from '@/lib/messaging/module-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';
import {
  CHECK_GROUPS,
  MAX_INNER_PAGES,
  type MetaSuggestion,
  type WebsiteAudit,
  type WebsiteCheck,
  type WebsiteCheckStatus,
  type WebsiteProfile,
} from '@/lib/messaging/website-messages';
import { WEB_ORIGIN } from '@/lib/web-origin';
import {
  SiteUrlError,
  auditBlockedHosts,
  parseSiteUrl,
  sitePermissionOrigins,
} from '@/lib/website/guard';
import { placeFromAddress } from '@/lib/website/normalize';
import { formatDateTime } from '@/lib/i18n/format';

export interface WebsiteViewProps {
  place: PlaceDetails | null;
  client: ModuleClient;
  vault: VaultStatus | null;
  download: (fileName: string, text: string) => void;
  /**
   * `chrome.permissions.request` for the site's origins. Called straight from
   * the click, before anything else is awaited (it needs the user gesture).
   */
  requestPermission: (originPatterns: string[]) => Promise<boolean>;
  /**
   * `chrome.permissions.remove` for exactly the origins asked above. Called
   * when the audit did not finish, so a refused or failed run keeps no access
   * (after a finished audit the service worker gives it back itself).
   */
  releasePermission?: (originPatterns: string[]) => Promise<unknown>;
  /** Hosts never audited. Default: the same list as the service worker. */
  blockedHosts?: readonly string[];
  now?: () => number;
}

/** The providers, Google, our API and our panel: refused before Chrome is asked. */
const BLOCKED_HOSTS = auditBlockedHosts([API_BASE, WEB_ORIGIN]);

/** One shape per state, so the four can be told apart without colour. */
const CHECK_ICON: Record<WebsiteCheckStatus, IconName> = {
  pass: 'ok',
  warn: 'warn',
  fail: 'error',
  na: 'minus',
};
const CHECK_TONE: Record<WebsiteCheckStatus, BadgeTone> = {
  pass: 'ok',
  warn: 'warn',
  fail: 'error',
  na: 'neutral',
};

/** NAP checks read as match / partial / missing; the others as ok / review / fix. */
function statusLabel(check: WebsiteCheck): string {
  return t(`website.status.${check.group === 'nap' ? 'nap.' : ''}${check.status}`);
}

/**
 * A row of the kit's checklist drawn by hand: a website check has four states
 * (pass, review, fix, not checked) and the kit's `CheckItem` knows three.
 */
function CheckRow({ check }: { check: WebsiteCheck }) {
  const note = check.note ? `website.note.${check.note}` : '';
  return (
    <li className="ui-checks__item" data-check={check.id} data-status={check.status}>
      <span className={cx('ui-checks__icon', check.status === 'warn' && 'text-warn')}>
        <Icon name={CHECK_ICON[check.status]} />
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span>{t(`website.check.${check.id}`)}</span>
          <Badge tone={CHECK_TONE[check.status]}>{statusLabel(check)}</Badge>
        </span>
        {check.expected ? (
          <span className="text-label break-words text-ink-3">
            {t('website.expected', { value: check.expected })}
          </span>
        ) : null}
        {check.found ? (
          <span className="text-label break-words text-ink-3">
            {t('website.found', { value: check.found })}
          </span>
        ) : null}
        {note && hasMessage(note) ? (
          <span className="text-label text-warn" data-note={check.note}>
            {t(note)}
          </span>
        ) : null}
      </span>
    </li>
  );
}

/** "Title: the text" — the name strong, the value after it. */
function MetaLine({ label, value }: { label: string; value: string }) {
  return (
    <span className="text-label min-w-0 flex-1 break-words text-ink-2">
      <span className="font-semibold text-ink">{label}</span> {value}
    </span>
  );
}

function AuditResult({
  audit,
  canSuggest,
  onSuggest,
  suggestion,
  suggesting,
}: {
  audit: WebsiteAudit;
  canSuggest: boolean;
  onSuggest: () => void;
  suggestion: MetaSuggestion | null;
  suggesting: boolean;
}) {
  const skipped = audit.pages.filter((p) => p.status === 'skipped');
  return (
    <div className="grid gap-3" data-testid="website-result">
      <GlassCard className="grid gap-2">
        <StatGrid columns={2}>
          <Stat
            flat
            label={t('website.score')}
            value={
              <span data-testid="website-score">
                {audit.score}
                <span className="ui-stat__unit"> / 100</span>
              </span>
            }
          />
          <Stat flat label={t('website.stat.fixes')} value={audit.fixes.length} />
        </StatGrid>
        <p className="text-caption break-all text-ink-3">
          {audit.finalUrl} ·{' '}
          {t('website.pagesRead', { count: audit.pages.length - skipped.length })}
          {skipped.length > 0 ? ` · ${t('website.pagesSkipped', { count: skipped.length })}` : ''}
        </p>
      </GlassCard>

      {audit.fixes.length > 0 ? (
        <Section title={t('website.fixFirst')} kind="eyebrow" level={3} card>
          <ol
            className="text-label list-decimal space-y-1 pl-5 text-ink"
            data-testid="website-fixes"
          >
            {audit.fixes.slice(0, 8).map((id) => (
              <li key={id} data-fix={id}>
                {t(`website.fix.${id}`)}
              </li>
            ))}
          </ol>
        </Section>
      ) : (
        <Notice tone="ok">{t('website.nothingToFix')}</Notice>
      )}

      {CHECK_GROUPS.map((group) => {
        const checks = audit.checks.filter((c) => c.group === group);
        if (checks.length === 0) return null;
        return (
          <Section
            key={group}
            data-group={group}
            title={t(`website.group.${group}`)}
            kind="eyebrow"
            level={3}
            card
          >
            <CheckList>
              {checks.map((c) => (
                <CheckRow key={c.id} check={c} />
              ))}
            </CheckList>
          </Section>
        );
      })}

      <Section title={t('website.meta')} kind="eyebrow" level={3} card>
        <p className="flex">
          <MetaLine
            label={t('website.currentTitle')}
            value={audit.site.title ?? t('website.none')}
          />
        </p>
        <p className="flex">
          <MetaLine
            label={t('website.currentDescription')}
            value={audit.site.metaDescription ?? t('website.none')}
          />
        </p>
        {canSuggest ? (
          <Button
            size="sm"
            // A long label: it may wrap instead of pushing the card wider than the panel.
            className="h-auto min-h-7 max-w-full self-start py-1 text-left leading-snug whitespace-normal"
            iconStart={<Icon name="ai" size={14} />}
            disabled={suggesting}
            data-testid="website-suggest"
            onClick={onSuggest}
          >
            {suggesting ? t('ai.generating') : t('website.suggest')}
          </Button>
        ) : null}
        {suggestion ? (
          <div className="grid gap-2" data-testid="website-suggestion">
            <p className="flex items-start gap-2">
              <MetaLine label={t('website.suggestedTitle')} value={suggestion.title} />
              <CopyButton value={suggestion.title} label={t('website.suggestedTitle')} />
            </p>
            <p className="flex items-start gap-2">
              <MetaLine label={t('website.suggestedDescription')} value={suggestion.description} />
              <CopyButton
                value={suggestion.description}
                label={t('website.suggestedDescription')}
              />
            </p>
          </div>
        ) : null}
      </Section>
    </div>
  );
}

/**
 * Website Audit: compares the website of the profile with the profile. The
 * site is fetched by the service worker after Chrome's permission prompt for
 * that one site; nothing is sent to our servers.
 */
export function WebsiteView({
  place,
  client,
  vault,
  download,
  requestPermission,
  releasePermission,
  blockedHosts = BLOCKED_HOSTS,
  now = Date.now,
}: WebsiteViewProps) {
  const [url, setUrl] = useState(place?.website ?? '');
  const [name, setName] = useState(place?.name ?? '');
  const [address, setAddress] = useState(place?.address ?? '');
  const [phone, setPhone] = useState(place?.phone ?? '');
  const [category, setCategory] = useState(place?.primaryCategory ?? '');
  const guess = placeFromAddress(place?.address ?? '');
  const [city, setCity] = useState(guess.city ?? '');
  const [neighborhood, setNeighborhood] = useState(guess.neighborhood ?? '');
  const [includeInner, setIncludeInner] = useState(true);
  const [audit, setAudit] = useState<WebsiteAudit | null>(null);
  const [history, setHistory] = useState<WebsiteAudit[]>([]);
  const [suggestion, setSuggestion] = useState<MetaSuggestion | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** An address that cannot be read: shown at the address field instead of under the form. */
  const [urlError, setUrlError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [suggesting, setSuggesting] = useState(false);

  // Follow the profile in the tab. Another business replaces every field, so the
  // audit never runs on the previous one; for the same business only the empty
  // fields are filled, keeping what the user typed.
  const placeKey = `${place?.cid ?? ''}|${place?.placeId ?? ''}|${place?.name ?? ''}`;
  const shownKey = useRef(placeKey);
  useEffect(() => {
    if (!place) return;
    const fromAddress = placeFromAddress(place.address ?? '');
    const next = {
      url: place.website ?? '',
      name: place.name,
      address: place.address ?? '',
      phone: place.phone ?? '',
      category: place.primaryCategory,
      city: fromAddress.city ?? '',
      neighborhood: fromAddress.neighborhood ?? '',
    };
    const changed = shownKey.current !== placeKey;
    shownKey.current = placeKey;
    const pick = (value: string) => (v: string) => (changed ? value : v || value);
    setUrl(pick(next.url));
    setName(pick(next.name));
    setAddress(pick(next.address));
    setPhone(pick(next.phone));
    setCategory(pick(next.category));
    setCity(pick(next.city));
    setNeighborhood(pick(next.neighborhood));
    if (changed) setUrlError(null);
  }, [place, placeKey]);

  const reload = useCallback(
    () => client.website.list().then(setHistory, () => undefined),
    [client],
  );
  useEffect(() => {
    void reload();
  }, [reload]);

  const hasLlm = LLM_PROVIDERS.some((p) => vault?.configured.some((c) => c.provider === p));
  const locked = Boolean(vault?.pinEnabled && vault.locked);
  const fail = (code: string) => setError(moduleErrorText('website', code));
  const codeOf = (err: unknown) => (err instanceof ModuleError ? err.code : 'internal_error');

  function start() {
    setError(null);
    setUrlError(null);
    let site: URL;
    try {
      // The same refusals as the service worker, before Chrome is asked for anything.
      site = parseSiteUrl(url, blockedHosts);
    } catch (err) {
      setUrlError(
        moduleErrorText('website', err instanceof SiteUrlError ? err.code : 'invalid_url'),
      );
      return;
    }
    // Still inside the click: Chrome only shows its prompt during a user gesture.
    const origins = sitePermissionOrigins(site, blockedHosts);
    const granted = requestPermission(origins);
    setBusy(true);
    setSuggestion(null);
    const profile: WebsiteProfile = {
      name: name.trim(),
      ...(address.trim() ? { address: address.trim() } : {}),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      ...(category.trim() ? { primaryCategory: category.trim() } : {}),
      ...(city.trim() ? { city: city.trim() } : {}),
      ...(neighborhood.trim() ? { neighborhood: neighborhood.trim() } : {}),
    };
    void granted
      .then(
        (yes) => yes,
        () => false,
      )
      .then(async (yes) => {
        if (!yes) {
          fail('permission_denied');
          return;
        }
        try {
          setAudit(await client.website.run(site.href, profile, includeInner));
          void reload();
        } catch (err) {
          fail(codeOf(err));
          // Refused, failed or the worker stopped: the access just granted is given back here.
          await releasePermission?.(origins).catch(() => undefined);
        }
      })
      .finally(() => setBusy(false));
  }

  async function suggest() {
    if (!audit) return;
    setSuggesting(true);
    setError(null);
    setUrlError(null);
    try {
      setSuggestion(await client.website.suggestMeta(audit.id));
    } catch (err) {
      setError(moduleErrorText('ai', codeOf(err)));
    } finally {
      setSuggesting(false);
    }
  }

  async function exportAudit(id: string) {
    try {
      const data = await client.website.export(id);
      const stamp = new Date(now()).toISOString().slice(0, 10);
      download(`website-audit-${stamp}.json`, JSON.stringify(data, null, 2));
    } catch (err) {
      setUrlError(null);
      fail(codeOf(err));
    }
  }

  const field = (
    label: string,
    fieldName: string,
    value: string,
    onChange: (v: string) => void,
    max: number,
    fieldError?: string | null,
  ) => (
    <Field label={label} error={fieldError ?? undefined}>
      <Input
        name={fieldName}
        value={value}
        maxLength={max}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );

  return (
    <>
      <Section title={t('website.title')} description={t('website.intro')}>
        <GlassCard
          as="form"
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && url.trim() && name.trim()) start();
          }}
        >
          {field(t('website.url'), 'website-url', url, setUrl, 2000, urlError)}
          <Section title={t('website.profile')} kind="eyebrow" level={3} card={{ tone: 'inset' }}>
            {field(t('ai.name'), 'website-name', name, setName, 300)}
            {field(t('audit.field.address'), 'website-address', address, setAddress, 500)}
            <div className="grid grid-cols-2 gap-x-3 gap-y-2">
              {field(t('audit.field.phone'), 'website-phone', phone, setPhone, 60)}
              {field(
                t('audit.field.primaryCategory'),
                'website-category',
                category,
                setCategory,
                120,
              )}
              {field(t('ai.city'), 'website-city', city, setCity, 120)}
              {field(
                t('website.neighborhood'),
                'website-neighborhood',
                neighborhood,
                setNeighborhood,
                120,
              )}
            </div>
            <p className="text-caption text-ink-3">{t('website.cityHelp')}</p>
          </Section>
          <Checkbox
            name="website-inner"
            checked={includeInner}
            onChange={(e) => setIncludeInner(e.target.checked)}
            label={t('website.includeInner', { max: MAX_INNER_PAGES })}
          />
          <Notice tone="info">
            <span data-testid="website-permission-note">{t('website.permissionNote')}</span>
          </Notice>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            block
            iconStart={<Icon name="website" />}
            disabled={busy || !url.trim() || !name.trim()}
          >
            {busy ? t('website.running') : t('website.run')}
          </Button>
        </GlassCard>
      </Section>

      {error ? <Notice tone="error">{error}</Notice> : null}

      {audit ? (
        <>
          <AuditResult
            audit={audit}
            canSuggest={hasLlm && !locked}
            onSuggest={() => void suggest()}
            suggestion={suggestion}
            suggesting={suggesting}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              iconStart={<Icon name="download" size={14} />}
              onClick={() => void exportAudit(audit.id)}
            >
              {t('ai.export')}
            </Button>
            {/* Every audit is in the local history: the report page reads it by its id. */}
            <PdfReportButton target={() => ({ ref: { kind: 'website', id: audit.id } })} />
          </div>
        </>
      ) : null}

      <Section
        title={t('website.history', { count: history.length })}
        level={3}
        actions={
          <Button
            size="sm"
            disabled={history.length === 0}
            onClick={() => void client.website.clear().then(reload, () => undefined)}
          >
            {t('ai.clear')}
          </Button>
        }
        card={{ padding: 'none' }}
      >
        {history.length > 0 ? (
          <List data-testid="website-history">
            {history.map((a) => (
              <ListItem
                key={a.id}
                title={
                  <button
                    type="button"
                    className="ui-link cursor-pointer text-left break-all"
                    onClick={() => {
                      setAudit(a);
                      setSuggestion(null);
                    }}
                  >
                    {a.finalUrl}
                  </button>
                }
                meta={`${a.score}/100 · ${formatDateTime(a.createdAt)}`}
              >
                <span className="flex flex-wrap items-center gap-2 pt-1">
                  <Button size="sm" onClick={() => void exportAudit(a.id)}>
                    {t('ai.export')}
                  </Button>
                  <PdfReportButton
                    testId="pdf-report-row"
                    target={() => ({ ref: { kind: 'website', id: a.id } })}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    tone="neutral"
                    iconStart={<Icon name="trash" size={14} />}
                    onClick={() => void client.website.delete(a.id).then(reload, () => undefined)}
                  >
                    {t('audits.delete')}
                  </Button>
                </span>
              </ListItem>
            ))}
          </List>
        ) : null}
      </Section>
    </>
  );
}
