import type { PlaceDetails } from '@gbp/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Notice, moduleErrorText } from '@/components/geogrid/common';
import { GridMap } from '@/components/map/GridMap';
import { areaAround } from '@/components/map/map-model';
import { PdfReportButton } from '@/components/report/PdfReportButton';
import { Button, Field, GlassCard, Icon, Input, RankPin, Section, Spinner } from '@/components/ui';
import { teleportFromStatus } from '@/lib/report/model';
import { ScanPlaceSchema, type ScanPlace } from '@/lib/history/schema';
import { t } from '@/lib/i18n';
import { ModuleError, type ModuleClient } from '@/lib/messaging/module-client';
import { TELEPORT_DEFAULT_ZOOM, type TeleportStatus } from '@/lib/messaging/teleport-messages';
import { formatTime } from '@/lib/i18n/format';

export interface TeleportViewProps {
  place: PlaceDetails | null;
  /** The tab the panel is open on; Teleport navigates it instead of opening a new one. */
  tabId: number | null;
  client: ModuleClient;
  defaultKeyword: string;
  /** Called back when the service worker stores a new result; returns an unsubscribe. */
  subscribe: (onChange: () => void) => () => void;
}

/** The profile as a teleport target: name and coordinates are required for matching. */
export function teleportTarget(place: PlaceDetails | null): ScanPlace | null {
  if (!place || place.lat === undefined || place.lng === undefined) return null;
  const parsed = ScanPlaceSchema.safeParse({
    name: place.name,
    lat: place.lat,
    lng: place.lng,
    ...(place.placeId ? { placeId: place.placeId } : {}),
    ...(place.cid ? { cid: place.cid } : {}),
    ...(place.featureId ? { featureId: place.featureId } : {}),
  });
  return parsed.success ? parsed.data : null;
}

/** How far around the business the point-picking map reaches (km). */
export const TELEPORT_RANGES_KM = [3, 10, 25, 50] as const;
export type TeleportRangeKm = (typeof TELEPORT_RANGES_KM)[number];

/** Depth the position pin is drawn with. */
const PIN_DEPTH = 20;

const timeText = (ms: number | null) => (ms === null ? '' : formatTime(ms));

export function TeleportView({
  place,
  tabId,
  client,
  defaultKeyword,
  subscribe,
}: TeleportViewProps) {
  // Kept once found: Teleport itself navigates this tab away from the business profile
  // (to the search it is checking), which would otherwise null out `place` mid-session and
  // hide the very results that navigation produced.
  const [target, setTarget] = useState<ScanPlace | null>(() => teleportTarget(place));
  useEffect(() => {
    const next = teleportTarget(place);
    if (next) setTarget(next);
  }, [place]);
  const [keyword, setKeyword] = useState(defaultKeyword);
  const [lat, setLat] = useState(target ? String(target.lat) : '');
  const [lng, setLng] = useState(target ? String(target.lng) : '');
  const [status, setStatus] = useState<TeleportStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rangeKm, setRangeKm] = useState<TeleportRangeKm>(TELEPORT_RANGES_KM[0]);

  useEffect(() => {
    if (defaultKeyword) setKeyword((k) => k || defaultKeyword);
  }, [defaultKeyword]);
  useEffect(() => {
    if (!target) return;
    setLat((v) => v || String(target.lat));
    setLng((v) => v || String(target.lng));
  }, [target]);

  const reload = useCallback(
    () => client.teleport.status().then(setStatus, () => undefined),
    [client],
  );
  useEffect(() => {
    void reload();
    return subscribe(() => void reload());
  }, [reload, subscribe]);

  // Panel reopened on the search tab (no profile there): fall back to the business the last
  // teleport was for, which the service worker keeps for the browser session.
  const storedTarget = status?.session?.target ?? null;
  useEffect(() => {
    if (storedTarget) setTarget((current) => current ?? storedTarget);
  }, [storedTarget]);

  // The area around the business the map opens on. It only changes with the range picked
  // below, so choosing a point does not move the map. The MapLibre map can also be zoomed
  // and dragged freely; the plain grid cannot, hence the range selector.
  const area = useMemo(() => (target ? areaAround(target, rangeKm) : undefined), [target, rangeKm]);

  if (!target || !area || tabId === null) return <Notice>{t('teleport.noPlace')}</Notice>;

  const latN = Number(lat);
  const lngN = Number(lng);
  const pointValid =
    lat.trim() !== '' &&
    lng.trim() !== '' &&
    Number.isFinite(latN) &&
    Number.isFinite(lngN) &&
    Math.abs(latN) <= 85 &&
    Math.abs(lngN) <= 180;
  const session = status?.session ?? null;

  async function go() {
    if (!target || !pointValid || tabId === null) return;
    setBusy(true);
    setError(null);
    try {
      setStatus(
        await client.teleport.start({
          keyword: keyword.trim(),
          lat: latN,
          lng: lngN,
          zoom: TELEPORT_DEFAULT_ZOOM,
          target,
          tabId,
        }),
      );
    } catch (err) {
      const code = err instanceof ModuleError ? err.code : 'internal_error';
      const fresh = await client.teleport.status().catch(() => null);
      if (fresh) setStatus(fresh);
      setError(moduleErrorText('teleport', code));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Section title={t('teleport.title')} description={t('teleport.intro')}>
        <GlassCard
          as="form"
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void go();
          }}
        >
          <Field label={t('teleport.keyword')}>
            <Input
              name="keyword"
              value={keyword}
              maxLength={100}
              start={<Icon name="search" size={14} />}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </Field>
          <p className="text-caption text-ink-3">{t('teleport.pickOnMap')}</p>
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label={t('teleport.range')}
            title={t('teleport.rangeHelp')}
            data-testid="teleport-range"
          >
            <span className="text-label text-ink-2">{t('teleport.range')}</span>
            {TELEPORT_RANGES_KM.map((km) => (
              <Button
                key={km}
                size="sm"
                data-range={km}
                aria-pressed={rangeKm === km}
                onClick={() => setRangeKm(km)}
              >
                {t('teleport.rangeKm', { km })}
              </Button>
            ))}
          </div>
          <GridMap
            pins={[]}
            depth={PIN_DEPTH}
            area={area}
            marker={pointValid ? { lat: latN, lng: lngN } : null}
            onMapClick={(a, b) => {
              setLat(a.toFixed(6));
              setLng(b.toFixed(6));
            }}
          />
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('geogrid.field.lat')}>
              <Input
                name="lat"
                inputMode="decimal"
                mono
                value={lat}
                onChange={(e) => setLat(e.target.value)}
              />
            </Field>
            <Field label={t('geogrid.field.lng')}>
              <Input
                name="lng"
                inputMode="decimal"
                mono
                value={lng}
                onChange={(e) => setLng(e.target.value)}
              />
            </Field>
          </div>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            block
            iconStart={<Icon name="teleport" />}
            disabled={busy || !pointValid || !keyword.trim()}
          >
            {t('teleport.go')}
          </Button>
        </GlassCard>
      </Section>

      {error ? <Notice tone="error">{error}</Notice> : null}

      {session?.result ? (
        <div className="flex flex-wrap items-center gap-2">
          <PdfReportButton
            target={() => {
              const teleport = teleportFromStatus(target, status);
              return teleport ? { payload: { type: 'teleport', teleport } } : null;
            }}
          />
        </div>
      ) : null}

      {session ? (
        <GlassCard
          as="section"
          className="flex items-start gap-3"
          data-testid="teleport-result"
          aria-live="polite"
        >
          {session.result ? (
            <RankPin
              aria-hidden="true"
              className="shrink-0"
              size={28}
              rank={session.result.rank}
              depth={PIN_DEPTH}
            />
          ) : (
            <Spinner className="mt-0.5 shrink-0" />
          )}
          <div className="grid min-w-0 gap-1">
            <p className="text-caption break-words text-ink-3">
              {session.keyword} · {session.lat.toFixed(5)}, {session.lng.toFixed(5)} ·{' '}
              {timeText(session.startedAt)}
            </p>
            {!session.result ? (
              <p className="text-ink-2">{t('teleport.waiting')}</p>
            ) : session.result.rank !== null ? (
              <p className="font-semibold text-ink">
                {t('teleport.result', { rank: session.result.rank, loaded: session.result.loaded })}
              </p>
            ) : (
              <p className="font-semibold text-ink">
                {t('teleport.absent', { loaded: session.result.loaded })}
              </p>
            )}
          </div>
        </GlassCard>
      ) : null}
    </>
  );
}
