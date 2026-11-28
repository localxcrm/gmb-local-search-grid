import { useEffect, useRef, useState } from 'react';
import { Notice, moduleErrorText } from '@/components/geogrid/common';
import { Button, Field, GlassCard, Icon, Select, Skeleton, Textarea } from '@/components/ui';
import { t } from '@/lib/i18n';
import {
  IMAGE_QUALITIES,
  IMAGE_SIZES,
  IMAGE_STYLES,
  MAX_IMAGE_TOPIC,
  type GeneratedImage,
  type ImageEstimate,
  type ImageParams,
  type ImageQuality,
  type ImageSize,
  type ImageStyle,
} from '@/lib/messaging/ai-image-messages';
import type { AiProfile } from '@/lib/messaging/ai-messages';
import { ModuleError, type ModuleClient } from '@/lib/messaging/module-client';
import { formatDecimal } from '@/lib/i18n/format';

export interface ImageToolProps {
  client: ModuleClient;
  /** Profile fields typed in the AI tab; null until a name is given. */
  profile: AiProfile | null;
  /** True when an OpenAI key is saved (images cannot use an Anthropic key). */
  openAi: boolean;
  locked: boolean;
  openOptions: () => void;
  /** Turns base64 image bytes into a local object URL (injected for tests). */
  toObjectUrl?: (base64: string, mime: string) => string;
  revokeObjectUrl?: (url: string) => void;
}

/** Decodes the image inside the page; the bytes never leave the browser. */
export function base64ToObjectUrl(base64: string, mime: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

const usd = (value: number) => `$${formatDecimal(value, value < 0.1 ? 3 : 2)}`;
const EXTENSION = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;

/**
 * Image generator of the AI tab: shows the approximate cost, asks for a
 * confirmation, then shows the picture as a local blob with a download link.
 */
export function ImageTool({
  client,
  profile,
  openAi,
  locked,
  openOptions,
  toObjectUrl = base64ToObjectUrl,
  revokeObjectUrl = (url) => URL.revokeObjectURL(url),
}: ImageToolProps) {
  const [topic, setTopic] = useState('');
  const [style, setStyle] = useState<ImageStyle>('photo');
  const [size, setSize] = useState<ImageSize>('1024x1024');
  const [quality, setQuality] = useState<ImageQuality>('low');
  const [estimate, setEstimate] = useState<ImageEstimate | null>(null);
  const [image, setImage] = useState<(GeneratedImage & { url: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastUrl = useRef<string | null>(null);
  const revoke = useRef(revokeObjectUrl);
  revoke.current = revokeObjectUrl;

  // The object URL lives only while this tool is open.
  useEffect(
    () => () => {
      if (lastUrl.current) revoke.current(lastUrl.current);
    },
    [],
  );

  const ready = openAi && !locked && profile !== null && topic.trim() !== '';
  // The estimate stays on screen until the picture arrives, so "busy with an estimate" is the generation.
  const making = busy && estimate !== null;
  const params = (): ImageParams | null =>
    profile ? { profile, topic: topic.trim(), style, size, quality } : null;
  const fail = (err: unknown) =>
    setError(moduleErrorText('ai', err instanceof ModuleError ? err.code : 'internal_error'));

  // Any change to what is being asked for needs a fresh estimate.
  const invalidate = () => {
    setEstimate(null);
    setError(null);
  };

  async function askEstimate() {
    const p = params();
    if (!p) return;
    setBusy(true);
    setError(null);
    try {
      setEstimate(await client.aiImage.estimate(p));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function generate() {
    const p = params();
    if (!p || !estimate) return;
    setBusy(true);
    setError(null);
    try {
      const made = await client.aiImage.generate(p, estimate.estimateUsd);
      if (lastUrl.current) revokeObjectUrl(lastUrl.current);
      const url = toObjectUrl(made.base64, made.mime);
      lastUrl.current = url;
      setImage({ ...made, url });
      setEstimate(null);
    } catch (err) {
      setEstimate(null);
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  const select = <T extends string>(
    name: string,
    label: string,
    value: T,
    options: readonly T[],
    text: (v: T) => string,
    onChange: (v: T) => void,
    className?: string,
  ) => (
    <Field label={label} className={className}>
      <Select
        name={name}
        value={value}
        onChange={(e) => {
          onChange(e.target.value as T);
          invalidate();
        }}
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {text(o)}
          </option>
        ))}
      </Select>
    </Field>
  );

  return (
    <div className="grid gap-3" data-testid="ai-image-tool">
      <p className="px-1 text-label text-ink-2">{t('aiImage.intro')}</p>
      {!openAi ? (
        <Notice
          tone="warn"
          actions={
            <Button size="sm" onClick={openOptions}>
              {t('geogrid.openKeys')}
            </Button>
          }
        >
          <p data-testid="ai-image-needs-openai">{t('aiImage.needsOpenAi')}</p>
        </Notice>
      ) : null}

      <GlassCard className="grid gap-3">
        <Field label={t('aiImage.topic')}>
          <Textarea
            name="image-topic"
            rows={2}
            value={topic}
            maxLength={MAX_IMAGE_TOPIC}
            onChange={(e) => {
              setTopic(e.target.value);
              invalidate();
            }}
          />
        </Field>
        {/* Three selects side by side need more than the narrowest panel: there the first takes a row. */}
        <div className="grid grid-cols-2 gap-2 min-[440px]:grid-cols-3">
          {select(
            'image-style',
            t('aiImage.style'),
            style,
            IMAGE_STYLES,
            (v) => t(`aiImage.style.${v}`),
            setStyle,
            'col-span-2 min-[440px]:col-span-1',
          )}
          {select(
            'image-size',
            t('aiImage.size'),
            size,
            IMAGE_SIZES,
            (v) => t(`aiImage.size.${v}`),
            setSize,
          )}
          {select(
            'image-quality',
            t('aiImage.quality'),
            quality,
            IMAGE_QUALITIES,
            (v) => t(`aiImage.quality.${v}`),
            setQuality,
          )}
        </div>

        {estimate ? (
          <Notice
            tone="info"
            actions={
              <>
                <Button
                  variant="primary"
                  size="sm"
                  loading={making}
                  disabled={busy || !ready}
                  data-testid="ai-image-confirm"
                  onClick={() => void generate()}
                >
                  {t('aiImage.confirm')}
                </Button>
                <Button size="sm" disabled={busy} onClick={invalidate}>
                  {t('aiImage.cancel')}
                </Button>
              </>
            }
          >
            <p data-testid="ai-image-estimate">
              {estimate.estimateUsd === null
                ? t('aiImage.estimateUnknown', { model: estimate.model })
                : t('aiImage.estimate', { cost: usd(estimate.estimateUsd), model: estimate.model })}
            </p>
          </Notice>
        ) : (
          <Button
            variant="primary"
            iconStart={<Icon name="cost" size={14} />}
            disabled={busy || !ready}
            data-testid="ai-image-estimate-button"
            onClick={() => void askEstimate()}
          >
            {t('aiImage.showCost')}
          </Button>
        )}
      </GlassCard>

      {error ? <Notice tone="error">{error}</Notice> : null}

      {making ? (
        <div className="grid gap-2" aria-busy="true" data-testid="ai-image-loading">
          <p className="px-1 text-label text-ink-2" role="status">
            {t('aiImage.generating')}
          </p>
          <Skeleton shape="card" height="auto" style={{ aspectRatio: size.replace('x', ' / ') }} />
        </div>
      ) : null}

      {image ? (
        <GlassCard tone="inset">
          <figure className="grid gap-2" data-testid="ai-image-result">
            <img src={image.url} alt={t('aiImage.alt')} className="w-full rounded-inner" />
            <figcaption className="flex flex-wrap items-center gap-2 text-caption text-ink-2">
              <span className="min-w-0 flex-1 wrap-anywhere">
                {image.model} · {image.size} ·{' '}
                {image.costUsd !== null
                  ? t('aiImage.cost', { cost: usd(image.costUsd) })
                  : image.estimateUsd !== null
                    ? t('aiImage.costApprox', { cost: usd(image.estimateUsd) })
                    : t('aiImage.costUnknown')}
              </span>
              {/* A link, so the browser saves the local blob: drawn as the kit's small button. */}
              <a
                href={image.url}
                download={`post-image-${image.createdAt}.${EXTENSION[image.mime]}`}
                className="ui-btn"
                data-variant="secondary"
                data-size="sm"
                data-testid="ai-image-download"
              >
                <span className="ui-btn__icon">
                  <Icon name="download" size={14} />
                </span>
                {t('aiImage.download')}
              </a>
            </figcaption>
            <p className="text-caption text-ink-3">{t('aiImage.localOnly')}</p>
          </figure>
        </GlassCard>
      ) : null}
    </div>
  );
}
