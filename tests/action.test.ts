import { expect, test } from 'bun:test';
import { actionView, PAUSED_TITLE } from '../lib/action.ts';
import { pageKey, type ContentState } from '../lib/messages.ts';

const state = (over: Partial<ContentState>): ContentState => ({
  frets: 0,
  ignoreSixth: false,
  offsets: null,
  enabled: true,
  blockCount: 1,
  changed: 0,
  wrapped: 0,
  riff: null,
  ...over,
});

const riff = { page: 'https://tabs.example/song', frets: 0, offsets: [0, 0, 0, 0, 0, 2], title: 'via Riff' };

test('idle when the page has no content script or nothing moved', () => {
  const idle = { text: '', icon: 'idle', color: 'active', title: null } as const;
  expect(actionView(null)).toEqual(idle);
  expect(actionView(state({}))).toEqual(idle);
  // Ignore 6th string alone moves nothing.
  expect(actionView(state({ ignoreSixth: true }))).toEqual(idle);
});

test('shows the step count, or * when only some strings moved', () => {
  expect(actionView(state({ frets: 3 }))).toEqual({ text: '+1.5', icon: 'active', color: 'active', title: null });
  expect(actionView(state({ offsets: [0, 0, 0, 0, 0, 2] })).text).toBe('*');
});

test('switched off keeps the count but greys out', () => {
  expect(actionView(state({ frets: -2, enabled: false }))).toEqual({
    text: '-1',
    icon: 'idle',
    color: 'paused',
    title: PAUSED_TITLE,
  });
  // Off with nothing to undo is just idle.
  expect(actionView(state({ enabled: false })).icon).toBe('idle');
});

test('the Riff tooltip stands only while the page is at Riff’s shift', () => {
  expect(actionView(state({ offsets: riff.offsets, riff })).title).toBe('via Riff');
  expect(actionView(state({ frets: 1, offsets: riff.offsets, riff })).title).toBeNull();
  expect(actionView(state({ riff })).title).toBeNull();
});

test('pages are keyed without the hash', () => {
  expect(pageKey('https://tabs.example/song?v=2#chorus')).toBe('https://tabs.example/song?v=2');
  expect(pageKey(undefined)).toBe('');
});
