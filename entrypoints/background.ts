import { TOGGLE_OVERLAY } from '@/components/messages';

/**
 * Background service worker: owns the two toggle entry points and relays them to
 * the active tab's content script.
 *
 * `chrome.action.onClicked` and `chrome.commands.onCommand` only fire in the
 * background context, so the SW relays a { type: TOGGLE_OVERLAY } message to the
 * active tab. The action has no popup (see wxt.config.ts) so onClicked fires.
 */
export default defineBackground(() => {
  function toggleActiveTab() {
    browser.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        if (tab?.id != null) {
          browser.tabs.sendMessage(tab.id, { type: TOGGLE_OVERLAY });
        }
      });
  }

  // Toolbar icon click.
  browser.action.onClicked.addListener(() => toggleActiveTab());

  // Keyboard command — must match the manifest command name exactly.
  browser.commands.onCommand.addListener((cmd) => {
    if (cmd === 'toggle-overlay') toggleActiveTab();
  });
});
