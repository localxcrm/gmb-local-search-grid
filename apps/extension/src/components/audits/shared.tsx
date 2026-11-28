import type { PlaceDetails } from '@gbp/shared';
import type { ReactNode } from 'react';
import { Field, Input, Segmented, Stat as KitStat } from '@/components/ui';
import { t } from '@/lib/i18n';
import type { AuditTarget } from '@/lib/messaging/audit-messages';
import { formatDecimal, formatNumber } from '@/lib/i18n/format';

/** Small building blocks of the audit views. */

export type DataSource = 'browser' | 'dataforseo';

const SOURCES = ['browser', 'dataforseo'] as const;

/** Where the data comes from: two native radios drawn as one segmented control. */
export function SourceToggle({
  value,
  onChange,
}: {
  value: DataSource;
  onChange: (source: DataSource) => void;
}) {
  return (
    <Segmented
      label={t('audits.source')}
      value={value}
      onChange={onChange}
      options={SOURCES.map((source) => ({ value: source, label: t(`audits.source.${source}`) }))}
    />
  );
}

export function Stat({
  label,
  value,
  testId,
}: {
  label: string;
  value: ReactNode;
  testId?: string;
}) {
  return <KitStat label={label} value={value} data-testid={testId} />;
}

export const dash = '—';
export const pctText = (v: number | null) => (v === null ? dash : `${formatNumber(v)}%`);
export const numText = (v: number | null, digits = 1) =>
  v === null ? dash : formatDecimal(v, digits);

/** DataForSEO target of a profile read on the page: CID when known, else its name. */
export function targetOf(place: Pick<PlaceDetails, 'name' | 'cid'>): AuditTarget {
  return place.cid && /^\d{1,30}$/.test(place.cid)
    ? { name: place.name.slice(0, 300), cid: place.cid }
    : { name: place.name.slice(0, 300) };
}

/** `lat,lng` for DataForSEO, or null without coordinates. */
export function coordinateOf(point: { lat?: number; lng?: number } | null | undefined) {
  if (!point || point.lat === undefined || point.lng === undefined) return null;
  return `${point.lat.toFixed(6)},${point.lng.toFixed(6)}`;
}

export const LANGUAGE_RE = /^[a-z]{2,3}(-[a-z0-9]{2,4})?$/i;

export function NumberField({
  label,
  value,
  min,
  max,
  onChange,
  name,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
  name: string;
}) {
  return (
    <Field label={label}>
      <Input
        name={name}
        type="number"
        min={min}
        max={max}
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </Field>
  );
}

export function TextField({
  label,
  value,
  onChange,
  name,
  maxLength = 100,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  name: string;
  maxLength?: number;
}) {
  return (
    <Field label={label}>
      <Input
        name={name}
        value={value}
        maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}
