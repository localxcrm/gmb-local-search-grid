import { setBridgeCaptureEnabled, startBridgeReceiver } from '@/lib/bridge/isolated';
import { ContentController } from '@/lib/content/controller';
import { findSearchListItems } from '@/lib/content/lists';
import { createContentMessenger } from '@/lib/content/messenger';
import { initLocale, watchLocale } from '@/lib/i18n/init';
import css from '@/styles/content-next.css?raw';
import { browser } from 'wxt/browser';

/**
 * Isolated content script for google.com/search: primary category chips on
 * the local 3-pack and the Local Finder (tbm=lcl), from captured responses
 * matched to the rendered results.
 */
export default defineContentScript({
  matches: ['https://www.google.com/search*'],
  runAt: 'document_start',
  main(ctx) {
    let stopBridge = (): void => undefined;
    const controller = new ContentController({
      surface: 'search',
      win: window,
      messenger: createContentMessenger(browser.runtime),
      css,
      // Cut off from the extension (updated or turned off with the tab open): `runtime.id` is gone.
      isAlive: () => {
        try {
          return Boolean(browser.runtime?.id);
        } catch {
          return false;
        }
      },
      // Also when the controller finds itself cut off and stops on its own.
      onDestroy: () => stopBridge(),
      onCaptureChange: setBridgeCaptureEnabled,
      findListItems: findSearchListItems,
    });
    stopBridge = startBridgeReceiver(window, (payload) => controller.onPayload(payload));
    // Blocks are drawn in the UI language: resolve it (one read of `storage.sync`)
    // before the controller may activate. Responses meanwhile wait in its buffer.
    void initLocale().finally(() => void controller.start());
    const stopLocale = watchLocale(() => controller.relabel());
    ctx.onInvalidated(() => {
      stopLocale();
      controller.destroy();
    });
  },
});
