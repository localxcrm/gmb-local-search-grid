import { CopyButton as KitCopyButton } from '@/components/ui';
import { t } from '@/lib/i18n';

/**
 * The kit's copy button with the extension's own words: an icon button named
 * "Copy <label>" that confirms the copy for a moment, also to screen readers.
 */
export function CopyButton({ value, label }: { value: string; label: string }) {
  return (
    <KitCopyButton
      value={value}
      label={label}
      copyLabel={t('common.copy')}
      copiedLabel={t('common.copied')}
    />
  );
}
