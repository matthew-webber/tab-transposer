import { actionView } from '@/lib/action';
import { isStateMessage, pageKey, type ContentRequest, type ContentState } from '@/lib/messages';
import { askRiff, hasRiffAccess, PAGE_ORIGINS, riffShift, riffTitle } from '@/lib/riff';

const SIZES = [16, 32, 48, 128] as const;
const iconSet = (dir: string) => Object.fromEntries(SIZES.map((s) => [s, `/${dir}/${s}.png`]));
const ICONS = { idle: iconSet('icon'), active: iconSet('icon-active') };
const COLORS = { active: '#f97316', paused: '#9ca3af' };
const DEFAULT_TITLE = browser.runtime.getManifest().action?.default_title ?? 'Tab Transposer';
const CONTENT_SCRIPT = '/content-scripts/content.js';

// Each page's state, including whether Riff's shift was applied to it, lives
// in its content script. This worker is stopped when idle, so it keeps only
// the Riff lookups in flight (tab → page), to skip duplicate tab events.
const following = new Map<number, string>();

export default defineBackground(() => {
  browser.action.setBadgeTextColor?.({ color: '#ffffff' });

  // The content script reports every change, including its own SPA resets.
  browser.runtime.onMessage.addListener((msg, sender) => {
    const tabId = sender.tab?.id;
    if (isStateMessage(msg) && tabId != null) void show(tabId, msg.state);
  });

  // Full loads finish with status "complete". SPA navigations (pushState) and
  // hash changes also report a new URL, and Chrome often marks them loading →
  // complete too, so don't assume a "loading" tab lost its content script: ask it.
  browser.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (info.status === 'complete' || (info.url && tab.status === 'complete')) void sync(tabId, tab.url);
  });

  // Turning Follow Riff on (from the popup) applies it to the open tab right
  // away; the permission prompt may have closed the popup.
  browser.permissions.onAdded.addListener(async ({ origins }) => {
    if (!origins?.some((o) => PAGE_ORIGINS.includes(o))) return;
    for (const tab of await browser.tabs.query({ active: true })) if (tab.id != null) void sync(tab.id, tab.url);
  });

  browser.tabs.onRemoved.addListener((tabId) => following.delete(tabId));
});

/** The content script's state, or null if this page doesn't have one. */
async function peek(tabId: number): Promise<ContentState | null> {
  try {
    const msg: ContentRequest = { type: 'peek' };
    return ((await browser.tabs.sendMessage(tabId, msg)) as ContentState | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Brings the toolbar button up to date, then follows Riff if this page hasn't yet. */
async function sync(tabId: number, url: string | undefined) {
  const state = await peek(tabId);
  await show(tabId, state);
  if (!url || !/^https?:/.test(url)) return;
  const page = pageKey(url);
  if (state?.riff?.page === page || following.get(tabId) === page) return;
  following.set(tabId, page);
  try {
    await followRiff(tabId, url, page);
  } finally {
    if (following.get(tabId) === page) following.delete(tabId);
  }
}

/**
 * If "Follow Riff" is on and this page is a saved Riff tab in a different
 * tuning from the one set in Riff, transpose it. Riff does the tuning maths.
 */
async function followRiff(tabId: number, url: string, page: string) {
  if (!(await hasRiffAccess())) return;
  const riff = await askRiff(url);
  const shift = riffShift(riff);
  if (!riff || !shift) return;
  try {
    // Skip if the tab moved on while we were asking.
    if (pageKey((await browser.tabs.get(tabId)).url) !== page) return;
    await browser.scripting.executeScript({ target: { tabId }, files: [CONTENT_SCRIPT] });
    const msg: ContentRequest = { type: 'set', ...shift, riff: { page, title: riffTitle(riff, shift) } };
    await browser.tabs.sendMessage(tabId, msg);
  } catch {
    // Tab closed, or a page we can't script (e.g. the Web Store).
  }
}

async function show(tabId: number, state: ContentState | null) {
  const view = actionView(state);
  try {
    await Promise.all([
      browser.action.setBadgeText({ tabId, text: view.text }),
      browser.action.setBadgeBackgroundColor({ tabId, color: COLORS[view.color] }),
      browser.action.setIcon({ tabId, path: ICONS[view.icon] }),
      browser.action.setTitle({ tabId, title: view.title ?? DEFAULT_TITLE }),
    ]);
  } catch {
    // Tab closed before we got here.
  }
}
