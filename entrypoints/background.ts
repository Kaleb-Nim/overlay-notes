import { db, deleteNote } from '@/lib/db';
import {
  CLEAR_PAGE,
  isClearPage,
  isGetTabState,
  isNotesChanged,
  isOpenLocalPdf,
  isReportState,
  isToggleOverlayFromPopup,
  TOGGLE_OVERLAY,
  TOGGLE_PDF_VIEWER,
  CLEAR_PDF_VIEWER,
  type TabStateView,
} from '@/components/messages';

/**
 * Background service worker: the per-tab state AUTHORITY + the badge driver
 * (Phase 4 — PERSIST-03/04).
 *
 * The action now has a popup (entrypoints/popup/ -> action.default_popup in
 * wxt.config.ts). A popup SUPPRESSES chrome.action.onClicked entirely (Pitfall 1),
 * so the old icon-click listener is GONE — the popup drives the overlay toggle via
 * the distinct TOGGLE_OVERLAY_FROM_POPUP message (OD-4). The keyboard command
 * (Ctrl/Cmd+Shift+Y) remains the DIRECT toggle path: commands.onCommand fires only
 * in this context, so the SW relays { type: TOGGLE_OVERLAY } to the active tab's
 * content script (the same relay the popup toggle reuses).
 *
 * Per-tab state (OD-3): an in-memory `Map<tabId, TabState>` — NO chrome.storage
 * (no `storage` permission added). The SW can be killed and lose the Map; it
 * SELF-HEALS because the content script reports its URL on inject + every route
 * change (REPORT_STATE), and GET_TAB_STATE does a live `hasNotes` read. The badge
 * is recomputed (set OR clear) on every REPORT_STATE so it never sticks across SPA
 * navigation (Pitfall 5).
 *
 * Trust boundary (T-04-01/02): content senders carry `sender.tab?.id` (a host page
 * cannot forge another tab's id); popup-origin commands carry NO `sender.tab`. The
 * onMessage branches gate accordingly — REPORT_STATE/NOTES_CHANGED require
 * `sender.tab?.id`; GET_TAB_STATE/TOGGLE_OVERLAY_FROM_POPUP/CLEAR_PAGE require
 * `!sender.tab` (popup origin) before acting.
 */
export default defineBackground(() => {
  interface TabState {
    normalizedUrl: string;
    hasNotes: boolean;
    overlayOn: boolean;
    mode: 'annotate' | 'browse';
    isPdfViewer: boolean;
  }

  // OD-3: in-memory per-tab Map (no chrome.storage, no `storage` permission).
  const state = new Map<number, TabState>();

  // Resolve the active tab's id (used by every popup-origin command). Popup
  // senders carry no `sender.tab`, so the SW asks the tabs API which tab the
  // popup is acting on — `activeTab` covers this with no broad `tabs` grant.
  async function getActiveTabId(): Promise<number | undefined> {
    const [tab] = await browser.tabs.query({
      active: true,
      currentWindow: true,
    });
    return tab?.id ?? undefined;
  }

  // The active-tab TOGGLE_OVERLAY relay. Reused by BOTH the keyboard command and
  // the popup toggle (OD-4): they are distinct INBOUND messages, but both enact
  // the same outbound relay to the content script that owns the overlay iframe.
  async function toggleActiveTab() {
    const tabId = await getActiveTabId();
    if (tabId != null) {
      const s = state.get(tabId);
      if (s?.isPdfViewer) {
        void browser.runtime.sendMessage({
          type: TOGGLE_PDF_VIEWER,
          normalizedUrl: s.normalizedUrl,
        });
      } else {
        void browser.tabs.sendMessage(tabId, { type: TOGGLE_OVERLAY });
      }
      // Best-effort optimistic flip; the content script's post-toggle
      // reportState() is the authoritative correction.
      if (s) s.overlayOn = !s.overlayOn;
    }
  }

  // OD-1: set the badge background ONCE (no tabId) to the brand indigo. The dot
  // text is per-tab; the color is global.
  browser.runtime.onInstalled.addListener(() => {
    void browser.action.setBadgeBackgroundColor({ color: '#6741d9' });
  });

  // Single message router. Returning a value from this async listener is how the
  // `browser` polyfill replies (GET_TAB_STATE relies on it); the other branches
  // resolve to undefined, which their fire-and-forget senders ignore.
  browser.runtime.onMessage.addListener(async (msg, sender) => {
    // CONTENT-ORIGIN: the per-tab URL/overlay/mode snapshot. `sender.tab?.id` is
    // set by Chromium for content senders and cannot be forged across tabs
    // (T-04-01). ALWAYS set OR clear the badge so it never sticks (Pitfall 5).
    if (isReportState(msg) && sender.tab?.id != null) {
      const tabId = sender.tab.id;
      const has = (((await db.notes.get(msg.normalizedUrl))?.elementCount) ?? 0) > 0;
      state.set(tabId, {
        normalizedUrl: msg.normalizedUrl,
        overlayOn: msg.overlayOn,
        mode: msg.mode,
        hasNotes: has,
        isPdfViewer: sender.url?.includes('/pdf-viewer.html') ?? false,
      });
      await browser.action.setBadgeText({ tabId, text: has ? '●' : '' });
      return;
    }

    // CONTENT-ORIGIN (relayed from the overlay iframe): the live 0<->>0 notes
    // boundary. Recompute the badge for that tab directly from the payload.
    if (isNotesChanged(msg) && sender.tab?.id != null) {
      const tabId = sender.tab.id;
      const s = state.get(tabId);
      if (s) s.hasNotes = msg.hasNotes;
      await browser.action.setBadgeText({
        tabId,
        text: msg.hasNotes ? '●' : '',
      });
      return;
    }

    // POPUP-ORIGIN (no sender.tab): the active tab's snapshot for the popup.
    if (isGetTabState(msg) && !sender.tab) {
      const tabId = await getActiveTabId();
      const tab = tabId != null ? await browser.tabs.get(tabId) : undefined;
      const localPdfUrl = isLocalPdfUrl(tab?.url) ? tab?.url ?? null : null;
      const s = tabId != null ? state.get(tabId) : undefined;
      if (s) {
        // Pitfall 4 cold-Map self-heal: re-read hasNotes live so a stale Map
        // entry (or a just-cleared record) reports the true DB state.
        const has = await hasNotesLive(s.normalizedUrl);
        return {
          normalizedUrl: s.normalizedUrl,
          hasNotes: has,
          overlayOn: s.overlayOn,
          mode: s.mode,
          localPdfUrl,
          isPdfViewer: s.isPdfViewer,
        } satisfies TabStateView;
      }
      // No URL known yet (cold SW, content not yet reported) — neutral default.
      return {
        normalizedUrl: null,
        hasNotes: false,
        overlayOn: false,
        mode: 'annotate',
        localPdfUrl,
        isPdfViewer: false,
      } satisfies TabStateView;
    }

    if (isOpenLocalPdf(msg) && !sender.tab) {
      const tabId = await getActiveTabId();
      const tab = tabId != null ? await browser.tabs.get(tabId) : undefined;
      if (!isLocalPdfUrl(tab?.url)) return;
      const viewerUrl = browser.runtime.getURL(
        `/pdf-viewer.html?src=${encodeURIComponent(tab.url)}`,
      );
      await browser.tabs.update(tabId, { url: viewerUrl });
      return;
    }

    // POPUP-ORIGIN: toggle the overlay on the active tab (OD-4, distinct from the
    // keyboard TOGGLE_OVERLAY so the SW can audit popup origin separately).
    if (isToggleOverlayFromPopup(msg) && !sender.tab) {
      await toggleActiveTab();
      return;
    }

    // POPUP-ORIGIN: clear the active page's notes (T-04-02: only from popup
    // origin). RESEARCH Pattern 4 — when the overlay is LIVE the iframe owns the
    // race-safe scene-clear + record delete (Pitfall 3); when it is OFF there is
    // no live writer, so the SW deletes the record directly.
    if (isClearPage(msg) && !sender.tab) {
      const tabId = await getActiveTabId();
      if (tabId == null) return;
      const s = state.get(tabId);
      if (s?.isPdfViewer && s.normalizedUrl) {
        await deleteNote(s.normalizedUrl);
        void browser.runtime.sendMessage({
          type: CLEAR_PDF_VIEWER,
          normalizedUrl: s.normalizedUrl,
        });
      } else if (s?.overlayOn) {
        void browser.tabs.sendMessage(tabId, { type: CLEAR_PAGE });
      } else if (s?.normalizedUrl) {
        await deleteNote(s.normalizedUrl);
      }
      await browser.action.setBadgeText({ tabId, text: '' });
      if (s) s.hasNotes = false;
      return;
    }
  });

  // Cheap live DB read for the cold-Map self-heal (kept local so the file's only
  // db dependency is the singleton + deleteNote).
  async function hasNotesLive(url: string): Promise<boolean> {
    return (((await db.notes.get(url))?.elementCount) ?? 0) > 0;
  }

  function isLocalPdfUrl(url: string | undefined): url is string {
    if (!url?.startsWith('file://')) return false;
    try {
      return new URL(url).pathname.toLowerCase().endsWith('.pdf');
    } catch {
      return false;
    }
  }

  // Re-assert the badge from the cached Map on tab switch (no DB hit). A tab with
  // no Map entry shows no badge until its content script reports.
  browser.tabs.onActivated.addListener(({ tabId }) => {
    const s = state.get(tabId);
    void browser.action.setBadgeText({ tabId, text: s?.hasNotes ? '●' : '' });
  });

  // Housekeep closed tabs so the Map never leaks tabIds.
  browser.tabs.onRemoved.addListener((tabId) => {
    state.delete(tabId);
  });

  // Keyboard command — the DIRECT toggle path (must match the manifest command
  // name exactly). Distinct from the popup toggle but reuses the same relay.
  browser.commands.onCommand.addListener((cmd) => {
    if (cmd === 'toggle-overlay') void toggleActiveTab();
  });
});
