// What the toolbar button shows for a tab, from its content script's state
// (null when the page has none, e.g. after a reload).
import type { ContentState } from './messages';
import { badgeText, sameShift } from './steps';

export interface ActionView {
  /** Badge text: the step count, "*" when only some strings moved, or "". */
  text: string;
  icon: 'idle' | 'active';
  /** Orange while transposed, grey while switched off. */
  color: 'active' | 'paused';
  /** Tooltip, or null for the default. */
  title: string | null;
}

export const PAUSED_TITLE = 'Transposition off for this page';

export function actionView(state: ContentState | null): ActionView {
  if (!state || !(state.frets || state.offsets)) return { text: '', icon: 'idle', color: 'active', title: null };
  const text = badgeText(state.frets) || '*';
  if (!state.enabled) return { text, icon: 'idle', color: 'paused', title: PAUSED_TITLE };
  // The Riff tooltip only stands while the page is at the shift Riff asked for.
  const title = state.riff && sameShift(state, state.riff) ? state.riff.title : null;
  return { text, icon: 'active', color: 'active', title };
}
