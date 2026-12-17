/** What the user (or Riff) asked for on the current page. */
export interface Settings {
  frets: number;
  /** Leave the 6th string untransposed. */
  ignoreSixth: boolean;
  /**
   * Extra frets per string on top of `frets`, 1st string first, for a tuning
   * whose strings don't all move the same (e.g. Standard → Drop D). Only
   * applied to staves with that many strings. Null when unused.
   */
  offsets: number[] | null;
  /** The on/off switch: off shows the tab as written but keeps the settings. */
  enabled: boolean;
}

/** The shift the background applied for Riff on this page, and its tooltip. */
export interface RiffApplied {
  /** Page (URL without hash) it was applied to. */
  page: string;
  frets: number;
  offsets: number[] | null;
  title: string;
}

/**
 * Popup or background → content script (via tabs.sendMessage). Omitted
 * settings in a `set` keep the page's current value.
 */
export type ContentRequest =
  /** Rescan the page and reply with its state. */
  | { type: 'get' }
  /** Reply with the state without touching the page. */
  | { type: 'peek' }
  /** Briefly highlight the frets that moved. */
  | { type: 'flash' }
  | ({ type: 'set'; frets: number; riff?: { page: string; title: string } } & Partial<Omit<Settings, 'frets'>>);

/** Content script reply to every ContentRequest. */
export interface ContentState extends Settings {
  blockCount: number;
  /** Frets whose number changed. */
  changed: number;
  /** Of those, how many went below 0 and moved up an octave. */
  wrapped: number;
  /** Set when Riff's shift was applied on this page (cleared on navigation). */
  riff: RiffApplied | null;
}

/** Content script → background and popup, whenever the page's state changes. */
export interface StateMessage {
  type: 'tab-transposer/state';
  state: ContentState;
}

export const isStateMessage = (msg: unknown): msg is StateMessage =>
  typeof msg === 'object' && msg !== null && (msg as StateMessage).type === 'tab-transposer/state';

/** A page's identity for per-page state: its URL without the hash. */
export const pageKey = (url: string | undefined) => (url ?? '').split('#')[0];
