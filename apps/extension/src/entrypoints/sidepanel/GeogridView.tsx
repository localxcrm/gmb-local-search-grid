import type { PlaceDetails } from '@gbp/shared';
import { estimateGeogridCost } from '@gbp/shared';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Notice, moduleErrorText } from '@/components/geogrid/common';
import { DataForSeoSignupLink } from '@/components/keys/DataForSeoSignupLink';
import { ScanResults } from '@/components/geogrid/ScanResults';
import { PdfReportButton } from '@/components/report/PdfReportButton';
import {
  Button,
  CostEstimate,
  Field,
  GlassCard,
  Icon,
  IconButton,
  Input,
  List,
  ListItem,
  Progress,
  Radio,
  RadioGroup,
  Section,
  Select,
  TabBar,
  tabId,
  tabPanelId,
} from '@/components/ui';
import {
  DEFAULT_RADIUS,
  RADIUS_PRESETS,
  coverageSummary,
  fieldNumber,
  isRadiusAllowed,
  radiusFromSpacing,
  radiusLimits,
  shortNumber,
  spacingFromRadius,
  suggestZoom,
  type GeogridPrefs,
} from '@/lib/geogrid/radius';
import { formatUsd } from '@/lib/history/metrics';
import { GRID_SIZES } from '@/lib/history/schema';
import { defaultSearchLanguage, t } from '@/lib/i18n';
import {
  DEFAULT_DEPTH,
  MAX_KEYWORDS,
  ScanParamsSchema,
  jobProgress,
  type GeogridJob,
  type ScanParams,
} from '@/lib/messaging/geogrid-messages';
import { ModuleError, type ModuleClient } from '@/lib/messaging/module-client';
import type { VaultStatus } from '@/lib/messaging/vault-messages';
import { geogridPrefsStore } from '@/lib/module-bindings';
import { scanFromJob } from '@/lib/report/model';

/** Where the radius of the last scan is remembered (this device only). */
export interface GeogridPrefsStore {
  load: () => Promise<GeogridPrefs | null>;
  save: (prefs: GeogridPrefs) => Promise<void>;
}

export interface GeogridViewProps {
  place: PlaceDetails | null;
  client: ModuleClient;
  vault: VaultStatus | null;
  defaultKeyword: string;
  /** Live job snapshots pushed by the service worker; returns an unsubscribe. */
  subscribeJobs: (onJob: (job: GeogridJob) => void) => () => void;
  openOptions: () => void;
  /** Defaults to `chrome.storage.local`. */
  prefs?: GeogridPrefsStore;
}

interface FormState {
  name: string;
  placeId: string;
  cid: string;
  featureId: string;
  lat: string;
  lng: string;
  keywords: string[];
  gridSize: ScanParams['gridSize'];
  /** Center-to-edge distance: the main control. Kept in step with `spacingValue`. */
  radiusValue: string;
  spacingValue: string;
  /** Unit of both the radius and the spacing. */
  spacingUnit: 'mi' | 'km';
  zoom: string;
  /** True until the user types a zoom: it then follows the spacing (see `suggestZoom`). */
  zoomAuto: boolean;
  mode: ScanParams['mode'];
  languageCode: string;
  device: ScanParams['device'];
}

function targetFields(place: PlaceDetails | null) {
  return {
    name: place?.name ?? '',
    placeId: place?.placeId ?? '',
    cid: place?.cid ?? '',
    featureId: place?.featureId ?? '',
    lat: place?.lat !== undefined ? String(place.lat) : '',
    lng: place?.lng !== undefined ? String(place.lng) : '',
  };
}

const num = (v: string) => (v.trim() === '' ? NaN : Number(v));

/** A new radius (or grid size, or unit): the spacing follows, and so does an untouched zoom. */
export function withRadius(
  f: FormState,
  change: Partial<Pick<FormState, 'radiusValue' | 'gridSize' | 'spacingUnit'>>,
): FormState {
  const next = { ...f, ...change };
  const radius = num(next.radiusValue);
  if (!Number.isFinite(radius) || radius <= 0) return next;
  const spacing = spacingFromRadius(radius, next.gridSize);
  return {
    ...next,
    spacingValue: fieldNumber(spacing),
    zoom: next.zoomAuto ? String(suggestZoom(spacing, next.spacingUnit)) : next.zoom,
  };
}

/** A new spacing typed in the advanced field: the radius follows. */
export function withSpacing(f: FormState, spacingValue: string): FormState {
  const next = { ...f, spacingValue };
  const spacing = num(spacingValue);
  if (!Number.isFinite(spacing) || spacing <= 0) return next;
  return {
    ...next,
    radiusValue: fieldNumber(radiusFromSpacing(spacing, next.gridSize)),
    zoom: next.zoomAuto ? String(suggestZoom(spacing, next.spacingUnit)) : next.zoom,
  };
}

export function initialForm(
  place: PlaceDetails | null,
  defaultKeyword: string,
  prefs: GeogridPrefs | null = null,
): FormState {
  const gridSize = 5;
  const start =
    prefs && isRadiusAllowed(prefs.radius, gridSize)
      ? prefs
      : { radius: DEFAULT_RADIUS.value, unit: DEFAULT_RADIUS.unit };
  return withRadius(
    {
      ...targetFields(place),
      keywords: [defaultKeyword],
      gridSize,
      radiusValue: fieldNumber(start.radius),
      spacingValue: '',
      spacingUnit: start.unit,
      zoom: '',
      zoomAuto: true,
      mode: 'live',
      languageCode: defaultSearchLanguage(),
      device: 'desktop',
    },
    {},
  );
}

/** Form → validated scan parameters (null when something is not valid). */
export function formToParams(f: FormState): ScanParams | null {
  const opt = (v: string) => (v.trim() ? v.trim() : undefined);
  const parsed = ScanParamsSchema.safeParse({
    target: {
      name: f.name.trim(),
      ...(opt(f.placeId) ? { placeId: opt(f.placeId) } : {}),
      ...(opt(f.cid) ? { cid: opt(f.cid) } : {}),
      ...(opt(f.featureId) ? { featureId: opt(f.featureId) } : {}),
      lat: num(f.lat),
      lng: num(f.lng),
    },
    keywords: f.keywords.map((k) => k.trim().replace(/\s+/g, ' ')).filter(Boolean),
    gridSize: f.gridSize,
    spacing: { value: num(f.spacingValue), unit: f.spacingUnit },
    zoom: num(f.zoom),
    mode: f.mode,
    languageCode: f.languageCode.trim(),
    device: f.device,
    depth: DEFAULT_DEPTH,
  });
  return parsed.success ? parsed.data : null;
}

/** A named group of fields inside the form card. */
function FieldGroup({
  legend,
  children,
  ...rest
}: {
  legend: string;
  children: ReactNode;
  'data-testid'?: string;
}) {
  return (
    <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0" {...rest}>
      <legend className="ui-eyebrow mb-1.5 p-0">{legend}</legend>
      {children}
    </fieldset>
  );
}

const KEYWORD_TABS = 'geogrid-kw';

const JOB_TONE = {
  running: 'action',
  waiting: 'action',
  done: 'action',
  failed: 'error',
  cancelled: 'neutral',
} as const satisfies Record<GeogridJob['status'], 'action' | 'neutral' | 'error'>;

function JobView({
  job,
  onCancel,
  onClose,
}: {
  job: GeogridJob;
  onCancel: () => void;
  onClose: () => void;
}) {
  const [k, setK] = useState(0);
  const progress = jobProgress(job);
  const open = job.status === 'running' || job.status === 'waiting';
  // The same array while the job has not changed: the map and the tables below keep theirs.
  const points = useMemo(() => job.points.filter((p) => p.k === k), [job.points, k]);
  const keywords = job.params.keywords;
  const results = (
    <ScanResults place={job.params.target} points={points} depth={job.params.depth} />
  );
  return (
    <section className="grid gap-3" aria-labelledby="geogrid-job-title" data-testid="geogrid-job">
      <GlassCard className="grid gap-3">
        <div className="grid gap-1">
          <p className="ui-eyebrow">{t('geogrid.title')}</p>
          <h2
            id="geogrid-job-title"
            className="text-title font-semibold tracking-tight break-words"
          >
            {job.params.target.name} · {keywords.join(', ')}
          </h2>
        </div>
        <Progress
          label={t(`geogrid.status.${job.status}`)}
          value={progress.finished}
          max={Math.max(1, progress.total)}
          count={t('geogrid.progress', { done: progress.finished, total: progress.total })}
          tone={JOB_TONE[job.status]}
          data-testid="job-status"
        />
        {job.error ? (
          <Notice tone={open ? 'warn' : 'error'}>
            {t('geogrid.jobError', { error: moduleErrorText('geogrid', job.error) })}
            {job.errorDetail ? ` ${t('byok.errorDetail', { detail: job.errorDetail })}` : null}
          </Notice>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          {open ? (
            <Button size="sm" iconStart={<Icon name="stop" size={14} />} onClick={onCancel}>
              {t('geogrid.cancel')}
            </Button>
          ) : null}
          {/* What is on screen now: the keyword picked below, finished or not. */}
          <PdfReportButton
            disabled={!points.some((p) => p.status === 'done')}
            target={() => {
              const scan = scanFromJob(job, k);
              return scan ? { payload: { type: 'geogrid', scan } } : null;
            }}
          />
          <Button
            size="sm"
            variant="ghost"
            iconStart={<Icon name="plus" size={14} />}
            onClick={onClose}
          >
            {t('geogrid.newScan')}
          </Button>
        </div>
      </GlassCard>
      <CostEstimate
        estimated={formatUsd(job.estimatedCost)}
        actual={formatUsd(job.actualCost)}
        estimatedLabel={t('geogrid.cost.estimated')}
        actualLabel={t('geogrid.cost.actual')}
        data-testid="job-cost"
      />
      {keywords.length > 1 ? (
        <>
          <TabBar
            label={t('geogrid.keywordTabs')}
            idPrefix={KEYWORD_TABS}
            items={keywords.map((kw, i) => ({ id: String(i), label: kw }))}
            value={String(k)}
            onChange={(id) => setK(Number(id))}
          />
          <div
            role="tabpanel"
            id={tabPanelId(KEYWORD_TABS, String(k))}
            aria-labelledby={tabId(KEYWORD_TABS, String(k))}
          >
            {results}
          </div>
        </>
      ) : (
        results
      )}
    </section>
  );
}

export function GeogridView({
  place,
  client,
  vault,
  defaultKeyword,
  subscribeJobs,
  openOptions,
  prefs = geogridPrefsStore,
}: GeogridViewProps) {
  const [form, setForm] = useState<FormState>(() => initialForm(place, defaultKeyword));
  // One id per keyword row, kept while the row exists: with the index as key, removing a
  // row in the middle would hand its field (and the focus) to the next keyword.
  const keywordIds = useRef<number[]>([]);
  const nextKeywordId = useRef(0);
  while (keywordIds.current.length < form.keywords.length) {
    keywordIds.current.push(nextKeywordId.current++);
  }
  keywordIds.current.length = form.keywords.length;
  // The radius of the last scan, unless the user already changed the coverage in this panel.
  const coverageTouched = useRef(false);
  useEffect(() => {
    let stale = false;
    prefs.load().then(
      (saved) => {
        if (stale || !saved || coverageTouched.current) return;
        setForm((f) =>
          isRadiusAllowed(saved.radius, f.gridSize)
            ? withRadius(f, { radiusValue: fieldNumber(saved.radius), spacingUnit: saved.unit })
            : f,
        );
      },
      () => undefined,
    );
    return () => {
      stale = true;
    };
  }, [prefs]);
  const [jobs, setJobs] = useState<Map<string, GeogridJob>>(new Map());
  const [openJobId, setOpenJobId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ params: ScanParams; cost: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Follow the profile open in the tab.
  // Keyed on the identity of the place so edits are kept while the same profile stays open.
  const placeRef = useRef(place);
  placeRef.current = place;
  const placeKey = `${place?.cid ?? ''}|${place?.placeId ?? ''}|${place?.name ?? ''}`;
  useEffect(() => {
    const current = placeRef.current;
    if (current) setForm((f) => ({ ...f, ...targetFields(current) }));
  }, [placeKey]);
  useEffect(() => {
    if (defaultKeyword)
      setForm((f) => (f.keywords.every((k) => !k) ? { ...f, keywords: [defaultKeyword] } : f));
  }, [defaultKeyword]);

  useEffect(() => {
    const put = (job: GeogridJob) => setJobs((m) => new Map(m).set(job.id, job));
    const unsubscribe = subscribeJobs(put);
    // The list may arrive after the port already pushed a newer state of a job: the
    // entry updated last stays.
    client.geogrid.list().then(
      (list) =>
        setJobs((m) => {
          const next = new Map(m);
          for (const job of list) {
            const held = next.get(job.id);
            if (!held || job.updatedAt > held.updatedAt) next.set(job.id, job);
          }
          return next;
        }),
      () => undefined,
    );
    return unsubscribe;
  }, [client, subscribeJobs]);

  const params = useMemo(() => formToParams(form), [form]);
  const keywordCount = Math.max(1, form.keywords.filter((k) => k.trim()).length);
  const estimate = estimateGeogridCost(form.gridSize, form.mode, keywordCount);
  const requests = form.gridSize * form.gridSize * keywordCount;

  const openJob = openJobId ? jobs.get(openJobId) : undefined;
  if (openJob) {
    return (
      <JobView
        job={openJob}
        onClose={() => setOpenJobId(null)}
        onCancel={() =>
          void client.geogrid.cancel(openJob.id).then(
            (j) => setJobs((m) => new Map(m).set(j.id, j)),
            () => undefined,
          )
        }
      />
    );
  }

  const hasKey = vault?.configured.some((c) => c.provider === 'dataforseo') ?? false;
  const locked = Boolean(vault?.pinEnabled && vault.locked);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const setCoverage = (change: Parameters<typeof withRadius>[1]) => {
    coverageTouched.current = true;
    setForm((f) => withRadius(f, change));
  };
  const radius = num(form.radiusValue);
  const spacing = num(form.spacingValue);
  const limits = radiusLimits(form.gridSize);
  const coverage = coverageSummary(form.gridSize, radius, form.spacingUnit);
  const radiusOk = isRadiusAllowed(radius, form.gridSize);
  const suggestedZoom =
    Number.isFinite(spacing) && spacing > 0 ? suggestZoom(spacing, form.spacingUnit) : null;

  async function start() {
    if (!confirming) return;
    setBusy(true);
    setError(null);
    try {
      const job = await client.geogrid.start(confirming.params, confirming.cost);
      // Remembered for the next scan (this device only).
      const { spacing: used, gridSize: size } = confirming.params;
      void prefs.save({ radius: radiusFromSpacing(used.value, size), unit: used.unit });
      setJobs((m) => new Map(m).set(job.id, job));
      setOpenJobId(job.id);
      setConfirming(null);
    } catch (err) {
      setError(
        moduleErrorText('geogrid', err instanceof ModuleError ? err.code : 'internal_error'),
      );
      setConfirming(null);
    } finally {
      setBusy(false);
    }
  }

  const recent = [...jobs.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 5);

  return (
    <section className="grid gap-3" aria-labelledby="geogrid-title">
      <h2 id="geogrid-title" className="text-title font-semibold tracking-tight">
        {t('geogrid.title')}
      </h2>
      {!hasKey ? (
        <Notice
          tone="warn"
          actions={
            <Button size="sm" onClick={openOptions}>
              {t('geogrid.openKeys')}
            </Button>
          }
        >
          <span className="grid justify-items-start gap-1">
            {t('geogrid.needsKey')}
            <DataForSeoSignupLink />
          </span>
        </Notice>
      ) : locked ? (
        <Notice tone="warn">{t('geogrid.keysLocked')}</Notice>
      ) : null}

      {recent.length > 0 ? (
        <Section title={t('geogrid.jobs')} level={3} card={{ padding: 'none' }}>
          <List density="compact">
            {recent.map((job) => {
              const p = jobProgress(job);
              return (
                <ListItem
                  key={job.id}
                  title={job.params.target.name}
                  meta={
                    <>
                      {job.params.keywords.join(', ')} · {p.finished}/{p.total} ·{' '}
                      {t(`geogrid.status.${job.status}`).split(' · ')[0]}
                    </>
                  }
                  trail={
                    <Button size="sm" onClick={() => setOpenJobId(job.id)}>
                      {t('geogrid.open')}
                    </Button>
                  }
                />
              );
            })}
          </List>
        </Section>
      ) : null}

      <GlassCard
        as="form"
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          if (!params) {
            setError(t('geogrid.invalidForm'));
            return;
          }
          setConfirming({
            params,
            cost: estimateGeogridCost(params.gridSize, params.mode, params.keywords.length),
          });
        }}
      >
        <FieldGroup legend={t('geogrid.target')}>
          <p className="text-caption text-ink-3">
            {place ? t('geogrid.fromTab') : t('geogrid.noPlace')}
          </p>
          <Field label={t('geogrid.field.name')}>
            <Input name="name" value={form.name} onChange={(e) => set('name', e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('geogrid.field.placeId')}>
              <Input
                name="placeId"
                mono
                value={form.placeId}
                onChange={(e) => set('placeId', e.target.value)}
              />
            </Field>
            <Field label={t('geogrid.field.cid')}>
              <Input
                name="cid"
                mono
                value={form.cid}
                onChange={(e) => set('cid', e.target.value)}
              />
            </Field>
            <Field label={t('geogrid.field.lat')}>
              <Input
                name="lat"
                inputMode="decimal"
                value={form.lat}
                onChange={(e) => set('lat', e.target.value)}
              />
            </Field>
            <Field label={t('geogrid.field.lng')}>
              <Input
                name="lng"
                inputMode="decimal"
                value={form.lng}
                onChange={(e) => set('lng', e.target.value)}
              />
            </Field>
          </div>
        </FieldGroup>

        <FieldGroup legend={t('geogrid.keywords', { max: MAX_KEYWORDS })}>
          {form.keywords.map((kw, i) => (
            <div key={keywordIds.current[i]} className="flex items-center gap-1.5">
              <Input
                name={`keyword-${i}`}
                aria-label={`${t('teleport.keyword')} ${i + 1}`}
                className="min-w-0 flex-1"
                value={kw}
                maxLength={100}
                onChange={(e) =>
                  set(
                    'keywords',
                    form.keywords.map((k, j) => (j === i ? e.target.value : k)),
                  )
                }
              />
              {form.keywords.length > 1 ? (
                <IconButton
                  label={t('geogrid.removeKeyword')}
                  variant="secondary"
                  onClick={() => {
                    keywordIds.current.splice(i, 1);
                    set(
                      'keywords',
                      form.keywords.filter((_, j) => j !== i),
                    );
                  }}
                >
                  <Icon name="close" />
                </IconButton>
              ) : null}
            </div>
          ))}
          {form.keywords.length < MAX_KEYWORDS ? (
            <Button
              size="sm"
              variant="ghost"
              className="justify-self-start"
              iconStart={<Icon name="plus" size={14} />}
              onClick={() => set('keywords', [...form.keywords, ''])}
            >
              {t('geogrid.addKeyword')}
            </Button>
          ) : null}
        </FieldGroup>

        <FieldGroup legend={t('geogrid.radius')} data-testid="coverage">
          <p className="text-caption text-ink-3">{t('geogrid.radiusHelp')}</p>
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label={t('geogrid.radiusPresets')}
          >
            {RADIUS_PRESETS.map((preset) => {
              const on = Number.isFinite(radius) && Math.abs(radius - preset) < 1e-6;
              return (
                <Button
                  key={preset}
                  size="sm"
                  data-radius={preset}
                  aria-pressed={on}
                  disabled={!isRadiusAllowed(preset, form.gridSize)}
                  onClick={() => setCoverage({ radiusValue: String(preset) })}
                >
                  {preset}
                </Button>
              );
            })}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Field label={t('geogrid.radiusValue')}>
              <Input
                name="radius"
                inputMode="decimal"
                value={form.radiusValue}
                aria-invalid={!radiusOk}
                onChange={(e) => setCoverage({ radiusValue: e.target.value })}
              />
            </Field>
            <Field label={t('geogrid.unit')}>
              <Select
                name="spacingUnit"
                value={form.spacingUnit}
                onChange={(e) => setCoverage({ spacingUnit: e.target.value as 'mi' | 'km' })}
              >
                <option value="mi">{t('geogrid.unit.mi')}</option>
                <option value="km">{t('geogrid.unit.km')}</option>
              </Select>
            </Field>
            <Field label={t('geogrid.gridSize')}>
              <Select
                name="gridSize"
                value={form.gridSize}
                onChange={(e) =>
                  setCoverage({ gridSize: Number(e.target.value) as ScanParams['gridSize'] })
                }
              >
                {GRID_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s}×{s}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {coverage && radiusOk ? (
            <p
              className="text-label font-medium text-ink"
              data-testid="coverage-summary"
              aria-live="polite"
            >
              {t('geogrid.summary', {
                grid: coverage.gridSize,
                spacing: coverage.spacing,
                side: coverage.side,
                unit: coverage.unit,
              })}
            </p>
          ) : (
            <p className="text-label text-error" data-testid="coverage-summary" role="alert">
              {t('geogrid.radiusRange', {
                grid: form.gridSize,
                min: shortNumber(limits.min),
                max: shortNumber(limits.max),
                unit: form.spacingUnit,
              })}
            </p>
          )}
          <details className="ui-disclosure">
            <summary>{t('geogrid.advancedSpacing')}</summary>
            <div className="mt-2">
              <Field
                label={t('geogrid.spacingIn', { unit: form.spacingUnit })}
                hint={t('geogrid.spacingHelp')}
              >
                <Input
                  name="spacing"
                  inputMode="decimal"
                  value={form.spacingValue}
                  onChange={(e) => {
                    coverageTouched.current = true;
                    setForm((f) => withSpacing(f, e.target.value));
                  }}
                />
              </Field>
            </div>
          </details>
        </FieldGroup>

        <div className="grid gap-2">
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('geogrid.zoom')}>
              <Input
                name="zoom"
                inputMode="numeric"
                value={form.zoom}
                onChange={(e) => setForm((f) => ({ ...f, zoom: e.target.value, zoomAuto: false }))}
              />
            </Field>
            <Field label={t('geogrid.language')}>
              <Input
                name="languageCode"
                value={form.languageCode}
                onChange={(e) => set('languageCode', e.target.value)}
              />
            </Field>
            <Field label={t('geogrid.device')}>
              <Select
                name="device"
                value={form.device}
                onChange={(e) => set('device', e.target.value as ScanParams['device'])}
              >
                <option value="desktop">{t('geogrid.device.desktop')}</option>
                <option value="mobile">{t('geogrid.device.mobile')}</option>
              </Select>
            </Field>
          </div>

          {suggestedZoom !== null ? (
            <p className="text-caption text-ink-3" data-testid="zoom-hint">
              {form.zoomAuto || num(form.zoom) === suggestedZoom
                ? t('geogrid.zoomAuto', { zoom: suggestedZoom })
                : t('geogrid.zoomManual', { zoom: suggestedZoom })}{' '}
              {!form.zoomAuto && num(form.zoom) !== suggestedZoom ? (
                <button
                  type="button"
                  className="ui-link"
                  onClick={() =>
                    setForm((f) => ({ ...f, zoom: String(suggestedZoom), zoomAuto: true }))
                  }
                >
                  {t('geogrid.zoomUse')}
                </button>
              ) : null}
            </p>
          ) : null}
        </div>

        <RadioGroup legend={t('geogrid.mode')}>
          {(['live', 'standard'] as const).map((mode) => (
            <Radio
              key={mode}
              name="mode"
              value={mode}
              checked={form.mode === mode}
              onChange={() => set('mode', mode)}
              label={t(`geogrid.mode.${mode}`)}
            />
          ))}
        </RadioGroup>

        <CostEstimate
          estimated={formatUsd(estimate)}
          estimatedLabel={t('geogrid.cost.estimated')}
          detail={t('geogrid.requests', { points: requests })}
          data-testid="estimate"
        />

        {error ? <Notice tone="error">{error}</Notice> : null}

        {confirming ? (
          <GlassCard tone="accent" className="grid gap-2" data-testid="confirm">
            <p className="text-body font-semibold text-ink">{t('geogrid.confirmTitle')}</p>
            <p className="text-label text-ink-2">
              {t('geogrid.confirmBody', {
                points: confirming.params.gridSize ** 2 * confirming.params.keywords.length,
                amount: formatUsd(confirming.cost),
              })}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={busy} onClick={() => void start()}>
                {t('geogrid.confirm')}
              </Button>
              <Button onClick={() => setConfirming(null)}>{t('geogrid.back')}</Button>
            </div>
          </GlassCard>
        ) : (
          <Button type="submit" variant="primary" size="lg" block disabled={!hasKey || locked}>
            {t('geogrid.run')}
          </Button>
        )}
      </GlassCard>
    </section>
  );
}
