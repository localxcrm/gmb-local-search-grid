import { useEffect, useState } from 'react';
import { Field, Input, Section } from '@/components/ui';
import { t } from '@/lib/i18n';
import type { StorageAreaLike } from '@/lib/platform';
import {
  MAX_REPORT_AUTHOR,
  MAX_REPORT_CONTACT,
  loadReportHeader,
  saveReportHeader,
  type ReportHeader,
} from '@/lib/report/header';
import { SavedFlag } from './SavedFlag';

/**
 * "Report header": the agency or author name and one contact line printed at
 * the top of every PDF report. Kept in the given area (`chrome.storage.local`:
 * this device only). Text only, no logo.
 */
export function ReportHeaderSettings({ area }: { area: StorageAreaLike }) {
  const [saved, setSaved] = useState<ReportHeader | null>(null);
  const [author, setAuthor] = useState('');
  const [contact, setContact] = useState('');
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadReportHeader(area).then((header) => {
      if (cancelled) return;
      setSaved(header);
      setAuthor(header.author);
      setContact(header.contact);
    });
    return () => {
      cancelled = true;
    };
  }, [area]);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(false), 1500);
    return () => clearTimeout(timer);
  }, [flash]);

  if (!saved) return null;

  const save = () => {
    if (author === saved.author && contact === saved.contact) return;
    void saveReportHeader(area, { author, contact }).then((next) => {
      setSaved(next);
      setAuthor(next.author);
      setContact(next.contact);
      setFlash(true);
    });
  };

  return (
    <Section
      size="lg"
      title={t('options.reportHeader')}
      titleId="report-header-title"
      description={t('options.reportHeaderHelp')}
      actions={<SavedFlag shown={flash} />}
      card
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label={t('options.reportAuthor')}>
          <Input
            name="reportAuthor"
            maxLength={MAX_REPORT_AUTHOR}
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            onBlur={save}
          />
        </Field>
        <Field label={t('options.reportContact')}>
          <Input
            name="reportContact"
            maxLength={MAX_REPORT_CONTACT}
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            onBlur={save}
          />
        </Field>
      </form>
    </Section>
  );
}
