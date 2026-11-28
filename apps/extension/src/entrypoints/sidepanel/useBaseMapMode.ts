import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { SETTINGS_KEY, loadSettings, type BaseMapMode } from '@/lib/settings';

/** The "Base map" setting, kept in step with the options page. Null until read. */
export function useBaseMapMode(): BaseMapMode | null {
  const [mode, setMode] = useState<BaseMapMode | null>(null);
  useEffect(() => {
    let cancelled = false;
    const read = () =>
      void loadSettings(browser.storage.sync).then((s) => {
        if (!cancelled) setMode(s.baseMap);
      });
    const onChanged = (changes: Record<string, unknown>, area: string) => {
      if (area === 'sync' && SETTINGS_KEY in changes) read();
    };
    read();
    browser.storage.onChanged.addListener(onChanged);
    return () => {
      cancelled = true;
      browser.storage.onChanged.removeListener(onChanged);
    };
  }, []);
  return mode;
}
