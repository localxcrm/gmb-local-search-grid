import { Badge, Icon } from '@/components/ui';
import { t } from '@/lib/i18n';

/**
 * "Saved", shown for a moment after a setting is stored. The `role="status"` element
 * stays in the page while empty, so screen readers announce the text when it appears.
 */
export function SavedFlag({ shown }: { shown: boolean }) {
  return (
    <span role="status" className="inline-flex">
      {shown ? (
        <Badge tone="ok" icon={<Icon name="check" size={12} />}>
          {t('options.saved')}
        </Badge>
      ) : null}
    </span>
  );
}
