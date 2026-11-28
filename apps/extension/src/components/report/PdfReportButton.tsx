import { createContext, useContext, useState } from 'react';
import { Button, Icon } from '@/components/ui';
import { hasMessage, t } from '@/lib/i18n';
import { ModuleError } from '@/lib/messaging/module-client';
import { openReport } from '@/lib/module-bindings';
import type { ReportOpener, ReportTarget } from '@/lib/report/open';

/**
 * How a "PDF report" button opens the report page. The default is the real
 * thing (a new tab on `report.html`); tests provide their own.
 */
export const ReportOpenerContext = createContext<ReportOpener>(openReport);

export function reportErrorText(error: unknown): string {
  const code = error instanceof ModuleError ? error.code : 'failed';
  const key = `report.error.${code}`;
  return hasMessage(key) ? t(key) : t('report.error.failed');
}

/**
 * "PDF report": opens the print layout of what the tab shows in a new tab,
 * where Chrome's print dialog saves it as a PDF. `target` is read on the
 * click, so it always describes what is on screen; null means there is
 * nothing to print yet.
 *
 * A small kit button by default. A caller that still passes its own
 * `className` gets a plain button with exactly those classes, as before.
 */
export function PdfReportButton({
  target,
  disabled = false,
  className,
  label,
  testId = 'pdf-report',
}: {
  target: () => ReportTarget | null;
  disabled?: boolean;
  className?: string;
  label?: string;
  testId?: string;
}) {
  const open = useContext(ReportOpenerContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    const wanted = target();
    if (!wanted) return;
    setBusy(true);
    setError(null);
    try {
      await open(wanted);
    } catch (err) {
      setError(reportErrorText(err));
    } finally {
      setBusy(false);
    }
  }

  const shared = {
    'data-testid': testId,
    title: t('report.buttonHelp'),
    disabled: disabled || busy,
    onClick: () => void run(),
  };

  return (
    <>
      {className === undefined ? (
        <Button size="sm" iconStart={<Icon name="printer" size={14} />} {...shared}>
          {label ?? t('report.button')}
        </Button>
      ) : (
        <button type="button" className={className} {...shared}>
          {label ?? t('report.button')}
        </button>
      )}
      {error ? (
        <span role="alert" className="text-caption text-error" data-testid={`${testId}-error`}>
          {error}
        </span>
      ) : null}
    </>
  );
}
