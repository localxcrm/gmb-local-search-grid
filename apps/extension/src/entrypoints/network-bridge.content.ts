import { startMainWorldBridge } from '@/lib/bridge/main-hooks';

/**
 * MAIN-world script (declared in the manifest with `world: "MAIN"`, Chrome 111+).
 * Observes the bodies of whitelisted responses the page already downloaded and
 * hands them to the isolated content script over a private MessagePort. No
 * chrome.* access, no requests, nothing left on `window`.
 */
export default defineContentScript({
  matches: ['https://www.google.com/maps/*', 'https://www.google.com/search*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    startMainWorldBridge(window);
  },
});
