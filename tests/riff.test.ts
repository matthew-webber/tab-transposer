import { expect, test } from 'bun:test';
import { riffShift, riffSummary, riffTitle, type RiffTranspose } from '../lib/riff.ts';

const answer = (over: Partial<RiffTranspose>): RiffTranspose => ({
  playTuning: 'D Standard',
  tab: { title: 'Song', artist: 'Band', tuning: 'Standard' },
  frets: 2,
  strings: [2, 2, 2, 2, 2, 2],
  ...over,
});

test('Riff’s per-string shift splits into frets and offsets', () => {
  expect(riffShift(answer({}))).toEqual({ frets: 2, offsets: null });
  expect(riffShift(answer({ playTuning: 'Drop D', frets: null, strings: [0, 0, 0, 0, 0, 2] }))).toEqual({
    frets: 0,
    offsets: [0, 0, 0, 0, 0, 2],
  });
});

test('older Riff versions only send frets', () => {
  expect(riffShift(answer({ strings: undefined }))).toEqual({ frets: 2, offsets: null });
});

test('nothing to do when Riff has no shift, no tab, or the same tuning', () => {
  expect(riffShift(null)).toBeNull();
  expect(riffShift(answer({ tab: null, frets: null, strings: null }))).toBeNull();
  expect(riffShift(answer({ tab: { title: 'Song', artist: 'Band', tuning: null } }))).toBeNull();
  expect(riffShift(answer({ playTuning: 'Standard', frets: 0, strings: [0, 0, 0, 0, 0, 0] }))).toBeNull();
  // Tunings Riff can't match (e.g. different string counts).
  expect(riffShift(answer({ frets: null, strings: null }))).toBeNull();
});

test('summarises what Riff said for the popup', () => {
  expect(riffSummary(null)).toBe('Riff isn’t running.');
  expect(riffSummary(answer({ playTuning: null }))).toBe('Following Riff. No tuning set in Riff.');
  expect(riffSummary(answer({ tab: null }))).toBe('Following Riff: tuned to D Standard.');
  expect(riffSummary(answer({ frets: null, strings: null }))).toBe('Riff: can’t match Standard to D Standard.');
  expect(riffSummary(answer({ playTuning: 'Standard', frets: 0, strings: [0, 0, 0, 0, 0, 0] }))).toBe(
    'Riff: already in Standard.',
  );
  expect(riffSummary(answer({}))).toBe('Riff: Standard → D Standard');
});

test('tooltip says what moved and why', () => {
  const dropD = answer({ playTuning: 'Drop D', frets: null, strings: [0, 0, 0, 0, 0, 2] });
  expect(riffTitle(dropD, riffShift(dropD)!)).toBe('6th string up 1 step for Drop D (tab is in Standard), via Riff');
  expect(riffTitle(answer({}), { frets: 2, offsets: null })).toBe('Up 1 step for D Standard (tab is in Standard), via Riff');
});
