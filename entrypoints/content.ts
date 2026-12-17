import { detectBlocks } from '@/lib/tab-detect';
import { stringShifts, transposeBodies, type FretMark } from '@/lib/transpose';
import { clampFrets, cleanOffsets } from '@/lib/steps';
import { pageKey, type ContentRequest, type ContentState, type RiffApplied, type StateMessage } from '@/lib/messages';

interface Instance {
  /** False once the extension was reloaded or removed under this page. */
  alive(): boolean;
  /** Puts the page back as written and stops watching it. */
  stop(): void;
}

// Injected on demand by the popup (activeTab + scripting) or the background
// (Follow Riff), so state lives only as long as this page does.
export default defineContentScript({
  registration: 'runtime',
  noScriptStartedPostMessage: true,
  main() {
    const w = window as Window & { __tabTransposer?: Instance | true };
    const prev = w.__tabTransposer;
    // Builds before this one only left `true` behind.
    if (prev === true || prev?.alive()) return;
    // A copy orphaned by an extension reload can't hear messages any more.
    prev?.stop();
    w.__tabTransposer = startTransposer();
  },
});

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'TEMPLATE', 'svg']);
const CHANGED = 'tab-transposer-changed';
const WRAPPED = 'tab-transposer-wrapped';
const FLASH_HOLD = 2200;
const FLASH_FADE = 500;

interface Segment {
  node: Text;
  start: number;
  end: number;
}

interface Edit {
  start: number;
  end: number;
  text: string;
  marks: FretMark[];
}

const isAlive = () => {
  try {
    return Boolean(browser.runtime?.id);
  } catch {
    return false;
  }
};

function startTransposer(): Instance {
  let frets = 0;
  let ignoreSixth = false;
  let offsets: number[] | null = null;
  let enabled = true;
  let riff: RiffApplied | null = null;
  let blockCount = 0;
  let changed = 0;
  let wrapped = 0;
  /** Text nodes we rewrote: original data and what we wrote, for exact restore. */
  const touched = new Map<Text, { original: string; written: string }>();

  // Moved frets are tracked as live ranges all the time, but only shown while
  // the popup's highlight button flashes them.
  const highlights = 'highlights' in CSS ? { changed: new Highlight(), wrapped: new Highlight() } : null;
  const style = document.createElement('style');
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  let fadeFrame = 0;

  const observer = new MutationObserver(() => {
    clearTimeout(pending);
    pending = setTimeout(() => {
      if (!isAlive()) return stop();
      const reset = syncPage();
      apply();
      if (reset) report();
    }, 250);
  });
  let pending: ReturnType<typeof setTimeout> | undefined;

  function restore() {
    for (const [node, { original, written }] of touched) {
      // If the page re-rendered this node, its new text is the original now.
      if (node.data === written) node.data = original;
    }
    touched.clear();
    highlights?.changed.clear();
    highlights?.wrapped.clear();
  }

  function apply() {
    observer.disconnect();
    restore();
    blockCount = changed = wrapped = 0;
    const live = enabled && Boolean(frets || offsets);
    for (const container of findContainers()) blockCount += transposeContainer(container, live);
    // Re-apply after the page (e.g. a React re-render) replaces the tab text.
    if (live) observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  }

  function transposeContainer(container: Element, live: boolean): number {
    const { text, segments } = collectText(container);
    const blocks = detectBlocks(text);
    if (!live) return blocks.length;

    const edits: Edit[] = [];
    for (const block of blocks) {
      const shifts = stringShifts(block.lines.length, frets, ignoreSixth, offsets);
      const { bodies, marks } = transposeBodies(block.lines.map((l) => l.body), shifts);
      block.lines.forEach((line, i) => {
        if (bodies[i] === line.body) return;
        edits.push({
          start: line.bodyStart,
          end: line.bodyStart + line.body.length,
          text: bodies[i],
          marks: marks.filter((m) => m.line === i),
        });
      });
    }
    // Back to front, so earlier offsets in a shared text node stay valid.
    // replaceData() also shifts the live highlight ranges made for later edits.
    edits.sort((a, b) => b.start - a.start);
    for (const edit of edits) {
      const hits = segments.filter((s) => s.end > edit.start && s.start < edit.end);
      hits.forEach((s, i) => {
        if (!touched.has(s.node)) touched.set(s.node, { original: s.node.data, written: '' });
        const from = Math.max(edit.start, s.start) - s.start;
        const to = Math.min(edit.end, s.end) - s.start;
        // The first text node of a line takes the whole new body.
        s.node.replaceData(from, to - from, i === 0 ? edit.text : '');
        if (i !== 0) return;
        for (const m of edit.marks) {
          changed++;
          if (m.wrapped) wrapped++;
          if (!highlights) continue;
          const range = new Range();
          range.setStart(s.node, from + m.col);
          range.setEnd(s.node, from + m.col + m.len);
          (m.wrapped ? highlights.wrapped : highlights.changed).add(range);
        }
      });
    }
    for (const [node, entry] of touched) entry.written = node.data;
    return blocks.length;
  }

  function paintFlash(alpha: number) {
    style.textContent =
      `::highlight(${CHANGED}) { background-color: rgba(249, 115, 22, ${(0.3 * alpha).toFixed(3)}); }\n` +
      `::highlight(${WRAPPED}) { background-color: rgba(220, 38, 38, ${(0.35 * alpha).toFixed(3)}); }`;
  }

  function endFlash() {
    clearTimeout(flashTimer);
    cancelAnimationFrame(fadeFrame);
    CSS.highlights?.delete(CHANGED);
    CSS.highlights?.delete(WRAPPED);
  }

  /** Shows the moved frets (octave jumps in red), then fades them out. */
  function flash() {
    if (!highlights) return;
    endFlash();
    // Some pages rebuild <head>; put our rules back if they went with it.
    if (!style.isConnected) (document.head ?? document.documentElement).append(style);
    paintFlash(1);
    CSS.highlights.set(CHANGED, highlights.changed);
    CSS.highlights.set(WRAPPED, highlights.wrapped);
    flashTimer = setTimeout(() => {
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / FLASH_FADE);
        paintFlash(1 - t);
        if (t < 1) fadeFrame = requestAnimationFrame(step);
        else endFlash();
      };
      fadeFrame = requestAnimationFrame(step);
    }, FLASH_HOLD);
  }

  const state = (): ContentState => ({ frets, ignoreSixth, offsets, enabled, blockCount, changed, wrapped, riff });

  /** Tells the background (badge) and an open popup about the new state. */
  function report() {
    const msg: StateMessage = { type: 'tab-transposer/state', state: state() };
    try {
      browser.runtime.sendMessage(msg).catch(() => {});
    } catch {
      // Extension reloaded under us.
    }
  }

  // SPA navigation (e.g. picking another tab version on Ultimate Guitar) gets a
  // fresh start, like a reload would. Hash changes don't count.
  let lastPage = pageKey(location.href);

  /** Resets the settings if the page changed since we last looked. True if anything was reset. */
  function syncPage(): boolean {
    const page = pageKey(location.href);
    if (page === lastPage) return false;
    lastPage = page;
    const wasSet = Boolean(frets || ignoreSixth || offsets || !enabled || riff);
    frets = 0;
    ignoreSixth = false;
    offsets = null;
    enabled = true;
    riff = null;
    return wasSet;
  }

  function set(msg: Extract<ContentRequest, { type: 'set' }>) {
    if (msg.riff) {
      // Riff's answer arrived after the page moved on; the new page gets its own.
      if (msg.riff.page !== lastPage) return;
    }
    frets = clampFrets(msg.frets);
    if (msg.ignoreSixth !== undefined) ignoreSixth = Boolean(msg.ignoreSixth);
    if (msg.offsets !== undefined) offsets = cleanOffsets(msg.offsets);
    if (msg.enabled !== undefined) enabled = Boolean(msg.enabled);
    if (msg.riff) riff = { page: msg.riff.page, frets, offsets, title: msg.riff.title };
  }

  const onMessage = (msg: ContentRequest, _sender: unknown, sendResponse: (state: ContentState) => void) => {
    if (!msg || !['get', 'peek', 'flash', 'set'].includes(msg.type)) return;
    // Answer for the page that's showing now, not one we navigated away from.
    const reset = syncPage();
    if (msg.type === 'set') {
      set(msg);
      apply();
      report();
    } else if (msg.type === 'get' || reset) {
      apply();
      if (reset) report();
    }
    if (msg.type === 'flash') flash();
    sendResponse(state());
  };
  browser.runtime.onMessage.addListener(onMessage);

  const navTimer = setInterval(() => {
    if (!isAlive()) return stop();
    if (syncPage()) {
      apply();
      report();
    }
  }, 500);

  function stop() {
    clearInterval(navTimer);
    clearTimeout(pending);
    observer.disconnect();
    endFlash();
    restore();
    style.remove();
    try {
      browser.runtime.onMessage.removeListener(onMessage);
    } catch {
      // Already gone with the extension.
    }
  }

  return { alive: isAlive, stop };
}

/** Outermost elements with preserved whitespace that contain dash-heavy text. */
function findContainers(): Set<Element> {
  const isPre = memo((el: Element) => {
    const ws = getComputedStyle(el).whiteSpace;
    return ws.startsWith('pre') || ws === 'break-spaces';
  });
  const containers = new Set<Element>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    let el = node.parentElement;
    if (!el || !(node as Text).data.includes('--') || SKIP.has(el.tagName) || el.isContentEditable) continue;
    if (!isPre(el)) continue;
    while (el.parentElement && el.parentElement !== document.body && isPre(el.parentElement)) el = el.parentElement;
    containers.add(el);
  }
  return containers;
}

/**
 * Concatenates a container's text, mapping offsets back to text nodes. <br>
 * and block-level children become virtual newlines so each stave line is
 * found even when the site renders one element per line.
 */
function collectText(root: Element): { text: string; segments: Segment[] } {
  let text = '';
  const segments: Segment[] = [];
  const newline = () => {
    if (text && !text.endsWith('\n')) text += '\n';
  };
  const visit = (parent: Node) => {
    for (let child = parent.firstChild; child; child = child.nextSibling) {
      if (child instanceof Text) {
        segments.push({ node: child, start: text.length, end: text.length + child.data.length });
        text += child.data;
      } else if (child instanceof Element) {
        if (SKIP.has(child.tagName)) continue;
        if (child.tagName === 'BR') {
          text += '\n';
          continue;
        }
        const display = getComputedStyle(child).display;
        if (display === 'none') continue;
        const block = !display.startsWith('inline') && display !== 'contents';
        if (block) newline();
        visit(child);
        if (block) newline();
      }
    }
  };
  visit(root);
  return { text, segments };
}

function memo<K, V>(fn: (key: K) => V): (key: K) => V {
  const cache = new Map<K, V>();
  return (key) => {
    if (!cache.has(key)) cache.set(key, fn(key));
    return cache.get(key)!;
  };
}
