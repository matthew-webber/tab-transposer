import { useCallback, useEffect, useRef, useState } from 'react';
import { clampFrets, describeShifts, formatSteps, MAX_FRETS, stepLabel } from '@/lib/steps';
import { stringShifts } from '@/lib/transpose';
import { isStateMessage, type ContentRequest, type ContentState, type Settings } from '@/lib/messages';
import { askRiff, dropRiffAccess, hasRiffAccess, requestRiffAccess, riffSummary, type RiffTranspose } from '@/lib/riff';

type View =
  | { status: 'loading' }
  | { status: 'unavailable' }
  | ({ status: 'ready'; tabId: number; url: string } & ContentState);

/** How long the highlight button stays lit: the page's hold plus fade. */
const FLASH_MS = 2700;

const request = (tabId: number, msg: ContentRequest) =>
  browser.tabs.sendMessage(tabId, msg) as Promise<ContentState>;

/** Injects the content script (once per page) and reads its current state. */
async function connect(): Promise<View> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id == null) throw new Error('No active tab');
  await browser.scripting.executeScript({ target: { tabId: tab.id }, files: ['/content-scripts/content.js'] });
  return { status: 'ready', tabId: tab.id, url: tab.url ?? '', ...(await request(tab.id, { type: 'get' })) };
}

export default function App() {
  const [view, setView] = useState<View>({ status: 'loading' });
  const [flashing, setFlashing] = useState(false);
  const latest = useRef(0);
  /** Our own `set` requests still waiting for a reply. */
  const inFlight = useRef(0);
  const tabId = view.status === 'ready' ? view.tabId : null;

  useEffect(() => {
    connect().then(setView, () => setView({ status: 'unavailable' }));
  }, []);

  // Changes made while the popup is open (Riff, an SPA navigation resetting
  // the page) arrive as broadcasts. Our own replies cover our own changes.
  useEffect(() => {
    if (tabId == null) return;
    const onMessage = (msg: unknown, sender: { tab?: { id?: number } }) => {
      if (!isStateMessage(msg) || sender.tab?.id !== tabId || inFlight.current) return;
      setView((v) => (v.status === 'ready' ? { ...v, ...msg.state } : v));
    };
    browser.runtime.onMessage.addListener(onMessage);
    return () => browser.runtime.onMessage.removeListener(onMessage);
  }, [tabId]);

  const update = useCallback(
    (next: { frets?: number; ignoreSixth?: boolean; offsets?: null; enabled?: boolean }) => {
      if (view.status !== 'ready') return;
      const settings: Settings = {
        frets: clampFrets(next.frets ?? view.frets),
        ignoreSixth: next.ignoreSixth ?? view.ignoreSixth,
        offsets: next.offsets === undefined ? view.offsets : null,
        enabled: next.enabled ?? view.enabled,
      };
      if ((Object.keys(settings) as (keyof Settings)[]).every((k) => settings[k] === view[k])) return;
      const id = ++latest.current;
      inFlight.current++;
      setView({ ...view, ...settings });
      request(view.tabId, { type: 'set', ...settings })
        .then(
          (state) => id === latest.current && setView((v) => (v.status === 'ready' ? { ...v, ...state } : v)),
          () => setView({ status: 'unavailable' }),
        )
        .finally(() => inFlight.current--);
    },
    [view],
  );

  const ready = view.status === 'ready';
  const on = ready && view.enabled;
  const canFlash = on && view.changed > 0;

  const flash = useCallback(() => {
    if (tabId == null || !canFlash) return;
    request(tabId, { type: 'flash' }).catch(() => {});
    setFlashing(true);
  }, [tabId, canFlash]);

  useEffect(() => {
    if (!flashing) return;
    const timer = setTimeout(() => setFlashing(false), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flashing]);

  const change = useCallback((frets: number) => update({ frets }), [update]);
  // Back to the tab as written, including per-string moves from a tuning change.
  const reset = useCallback(() => update({ frets: 0, offsets: null }), [update]);

  useEffect(() => {
    if (view.status !== 'ready' || !view.enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (['ArrowUp', 'ArrowRight', '+', '='].includes(e.key)) change(view.frets + 1);
      else if (['ArrowDown', 'ArrowLeft', '-'].includes(e.key)) change(view.frets - 1);
      else if (e.key === '0') reset();
      else if (e.key === 'h') flash();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, change, reset, flash]);

  const header = (
    <Header
      on={on}
      shifted={ready && Boolean(view.frets || view.offsets)}
      canToggle={ready}
      onToggle={() => update({ enabled: !on })}
      canFlash={canFlash}
      flashing={flashing}
      onFlash={flash}
    />
  );

  if (view.status === 'loading') return <main className="popup">{header}</main>;
  if (view.status === 'unavailable') {
    return (
      <main className="popup">
        {header}
        <section className="body">
          <p className="note">Can’t run on this page.</p>
        </section>
      </main>
    );
  }

  const { frets, ignoreSixth, offsets, blockCount, wrapped } = view;
  const shifted = Boolean(frets || offsets);
  return (
    <main className="popup">
      {header}
      <section className={on ? 'body' : 'body off'} aria-disabled={!on}>
        <div className="control">
          <button
            type="button"
            className="step"
            aria-label="Down half a step"
            disabled={!on || frets <= -MAX_FRETS}
            onClick={() => change(frets - 1)}
          >
            −
          </button>
          <output
            className={shifted ? 'value active' : 'value'}
            aria-live="polite"
            title={on && shifted ? 'Click to reset' : undefined}
            onClick={on ? reset : undefined}
          >
            {formatSteps(frets)}
          </output>
          <button
            type="button"
            className="step"
            aria-label="Up half a step"
            disabled={!on || frets >= MAX_FRETS}
            onClick={() => change(frets + 1)}
          >
            +
          </button>
        </div>
        <p className="label">
          {!on
            ? 'Off: showing the tab as written'
            : offsets
              ? describeShifts(stringShifts(offsets.length, frets, ignoreSixth, offsets))
              : stepLabel(frets)}
        </p>
        {blockCount === 0 ? (
          <p className="note">No tab found on this page.</p>
        ) : (
          <label className="option" title="Leave the low string as written, e.g. for a drop D tab on a guitar in D standard">
            <input
              type="checkbox"
              checked={ignoreSixth}
              disabled={!on}
              onChange={(e) => update({ ignoreSixth: e.target.checked })}
            />
            Ignore 6th string
          </label>
        )}
        {on && wrapped > 0 && (
          <p className="note" title="These went below 0, so they're played an octave up">
            {wrapped} {wrapped === 1 ? 'fret' : 'frets'} moved up an octave
          </p>
        )}
      </section>
      <RiffFooter url={view.url} />
    </main>
  );
}

interface HeaderProps {
  on: boolean;
  shifted: boolean;
  canToggle: boolean;
  onToggle(): void;
  canFlash: boolean;
  flashing: boolean;
  onFlash(): void;
}

function Header({ on, shifted, canToggle, onToggle, canFlash, flashing, onFlash }: HeaderProps) {
  return (
    <header className="bar">
      <div className="brand">
        <img className="logo" src={on && shifted ? '/icon-active/32.png' : '/icon/32.png'} alt="" />
        <span>Tab Transposer</span>
      </div>
      <div className="tools">
        <button
          type="button"
          className={flashing ? 'icon-button lit' : 'icon-button'}
          aria-label="Highlight changed frets"
          title="Highlight changed frets (H)"
          disabled={!canFlash}
          onClick={onFlash}
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path
              d="M10.2 2.1 13.9 5.8 8.1 11.6H5.4L4.4 10.6V7.9Z M4.4 10.6 2.6 12.4 4.2 13 5.4 11.6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <rect className="ink" x="8" y="13.2" width="6.5" height="1.8" rx="0.9" />
          </svg>
        </button>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={on}
          aria-label="Transpose this page"
          title={on ? 'On: click to show the tab as written' : 'Off: click to transpose again'}
          disabled={!canToggle}
          onClick={onToggle}
        >
          <span className="knob" />
        </button>
      </div>
    </header>
  );
}

type Riff = { status: 'loading' } | { status: 'off' } | { status: 'on'; info: RiffTranspose | null };

/**
 * "Follow Riff": once on, tabs saved in Riff open transposed to the tuning set
 * in Riff's sidebar (see entrypoints/background.ts).
 */
function RiffFooter({ url }: { url: string }) {
  const [riff, setRiff] = useState<Riff>({ status: 'loading' });

  const refresh = useCallback(async () => {
    setRiff((await hasRiffAccess()) ? { status: 'on', info: await askRiff(url) } : { status: 'off' });
  }, [url]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (riff.status === 'loading') return <footer className="riff" />;
  if (riff.status === 'off') {
    return (
      <footer className="riff">
        <button
          type="button"
          className="link"
          title="Tabs saved in Riff open already transposed to the tuning you set in Riff"
          // The permission prompt can close the popup; the grant still sticks,
          // and the background then applies Riff to this tab.
          onClick={() => requestRiffAccess().then(refresh, refresh)}
        >
          Follow Riff’s tuning…
        </button>
      </footer>
    );
  }
  return (
    <footer className="riff">
      <span className="riff-status" title={riffSummary(riff.info)}>
        {riffSummary(riff.info)}
      </span>
      <button type="button" className="link" onClick={() => dropRiffAccess().then(refresh, refresh)}>
        Turn off
      </button>
    </footer>
  );
}
