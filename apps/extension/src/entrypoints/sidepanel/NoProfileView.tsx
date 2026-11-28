import type { PageKind, PlaceDetails } from '@gbp/shared';
import { useEffect, useState } from 'react';
import {
  Button,
  EmptyState,
  GlassCard,
  Icon,
  List,
  Notice,
  Section,
  Spinner,
} from '@/components/ui';
import { t } from '@/lib/i18n';
import { placeKeyOf } from '@/lib/local-scan/scan';
import { formatDecimal } from '@/lib/i18n/format';

/** How long a profile page may take to be read before the panel says so. */
export const PROFILE_WAIT_MS = 8_000;

/**
 * The tab is one of our pages but no content script answers on it: it was
 * opened before the extension was installed or updated and could not be fixed
 * from the service worker. One reload of the tab does it.
 */
export function StaleTabNotice({ onReload }: { onReload: () => void }) {
  return (
    <Notice
      tone="warn"
      data-testid="stale-tab"
      title={t('panel.staleTab')}
      actions={
        <Button
          variant="primary"
          size="sm"
          iconStart={<Icon name="refresh" size={14} />}
          onClick={onReload}
        >
          {t('panel.reloadTab')}
        </Button>
      }
    >
      {t('panel.staleTabHelp')}
    </Notice>
  );
}

export interface NoProfileViewProps {
  /** Kind of the page the tab shows. */
  pageKind: PageKind;
  /** Identity of that page (tab and route): the wait starts over when it changes. */
  pageKey: string;
  /** Results the page listed (a Maps search, the Local Finder, a local pack). */
  places: readonly PlaceDetails[];
  /** A result was picked: open it on the page. */
  onOpen: (place: PlaceDetails) => void;
  /** "Read this page again". */
  onReadAgain: () => void;
  waitMs?: number;
}

function ratingText(place: PlaceDetails): string | null {
  if (place.rating === undefined) return null;
  const count = place.reviewCount === undefined ? '' : ` (${place.reviewCount})`;
  return `${formatDecimal(place.rating, 1)} ★${count}`;
}

/**
 * The Audit tab when the tab has no open profile. Each kind of page gets its
 * own words instead of an endless "waiting":
 * - a result list: the loaded results, to pick one from;
 * - the map without a search: what to do next;
 * - a profile page still being read: "waiting", for a few seconds only, then
 *   a way to read the page again.
 */
export function NoProfileView({
  pageKind,
  pageKey,
  places,
  onOpen,
  onReadAgain,
  waitMs = PROFILE_WAIT_MS,
}: NoProfileViewProps) {
  const [timedOut, setTimedOut] = useState(false);
  const waiting = pageKind === 'maps_place';
  useEffect(() => {
    setTimedOut(false);
    if (!waiting) return;
    const timer = setTimeout(() => setTimedOut(true), waitMs);
    return () => clearTimeout(timer);
  }, [waiting, pageKey, waitMs]);

  const readAgain = (
    <Button size="sm" iconStart={<Icon name="refresh" size={14} />} onClick={onReadAgain}>
      {t('panel.readAgain')}
    </Button>
  );

  if (waiting) {
    return timedOut ? (
      <Notice tone="warn" data-testid="profile-timeout" actions={readAgain}>
        {t('panel.placeTimeout')}
      </Notice>
    ) : (
      <GlassCard
        className="flex items-center gap-2 text-ink-2"
        role="status"
        data-testid="profile-waiting"
      >
        <Spinner />
        {t('panel.waitingPlace')}
      </GlassCard>
    );
  }

  if (pageKind === 'other') {
    return (
      <GlassCard padding="none">
        <EmptyState icon="search" title={t('panel.mapsHome')} data-testid="maps-home" />
      </GlassCard>
    );
  }

  if (places.length === 0) {
    return (
      <GlassCard padding="none">
        <EmptyState
          icon="search"
          title={t('panel.listEmpty')}
          action={readAgain}
          data-testid="list-empty"
        />
      </GlassCard>
    );
  }

  return (
    <Section
      title={t('panel.pickBusiness')}
      titleId="pick-title"
      description={t('panel.pickBusinessHelp', { count: places.length })}
      card={{ padding: 'none' }}
    >
      <List data-testid="listed-places">
        {places.map((place, i) => {
          const secondary = place.categories.filter((c) => c !== place.primaryCategory).length;
          const rating = ratingText(place);
          return (
            // The row itself is the button (the kit's interactive list row), so it carries the test id.
            <li key={`${placeKeyOf(place)}:${i}`} className="ui-list__item" data-interactive="">
              <button
                type="button"
                className="ui-list__action"
                data-testid="listed-place"
                title={t('panel.openOnPage', { name: place.name })}
                onClick={() => onOpen(place)}
              >
                <span className="ui-list__content">
                  <span className="ui-list__title">{place.name}</span>
                  <span className="ui-list__meta">
                    <span className="text-action">★</span> {place.primaryCategory}
                    {secondary > 0 ? ` · ${t('panel.secondaryCount', { count: secondary })}` : ''}
                    {rating ? ` · ${rating}` : ''}
                  </span>
                </span>
                <span className="ui-list__trail" aria-hidden="true">
                  <Icon name="chevronRight" size={14} />
                </span>
              </button>
            </li>
          );
        })}
      </List>
    </Section>
  );
}
