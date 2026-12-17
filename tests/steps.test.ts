import { expect, test } from 'bun:test';
import {
  badgeText,
  clampFrets,
  cleanOffsets,
  describeShifts,
  formatSteps,
  sameShift,
  splitShifts,
  stepLabel,
} from '../lib/steps.ts';

test('clamps to ±5 whole steps', () => {
  expect(clampFrets(11)).toBe(10);
  expect(clampFrets(-12)).toBe(-10);
  expect(clampFrets(Number.NaN)).toBe(0);
});

test('formats the value, badge and label', () => {
  expect([0, 1, 3, -4].map(formatSteps)).toEqual(['0', '+0.5', '+1.5', '−2']);
  expect([0, 3, -4, 10].map(badgeText)).toEqual(['', '+1.5', '-2', '+5']);
  expect([0, 1, -2, 3, -10].map(stepLabel)).toEqual(['', 'Up ½ step', 'Down 1 step', 'Up 1½ steps', 'Down 5 steps']);
});

test('per-string shifts split into the common move plus offsets', () => {
  expect(splitShifts([2, 2, 2, 2, 2, 2])).toEqual({ frets: 2, offsets: null });
  // Standard tab, played in Drop D.
  expect(splitShifts([0, 0, 0, 0, 0, 2])).toEqual({ frets: 0, offsets: [0, 0, 0, 0, 0, 2] });
  // Drop D tab, played in D Standard.
  expect(splitShifts([2, 2, 2, 2, 2, 0])).toEqual({ frets: 2, offsets: [0, 0, 0, 0, 0, -2] });
  // Standard → Open G: a 3–3 tie goes to the smaller move.
  expect(splitShifts([2, 0, 0, 0, 2, 2])).toEqual({ frets: 0, offsets: [2, 0, 0, 0, 2, 2] });
});

test('describes per-string shifts', () => {
  expect(describeShifts([0, 0, 0, 0, 0, 2])).toBe('6th string up 1 step');
  expect(describeShifts([2, 2, 2, 2, 2, 0])).toBe('Up 1 step, 6th string as written');
  expect(describeShifts([2, 0, 0, 0, 2, 2])).toBe('1st, 5th and 6th strings up 1 step');
  expect(describeShifts([5, 5, 5, 5, 5, 7])).toBe('Up 2½ steps, 6th string up 3½ steps');
  expect(describeShifts([0, 0, 0, 0])).toBe('');
});

test('offsets from a message are validated', () => {
  expect(cleanOffsets([0, 0, 0, 0, 0, 2])).toEqual([0, 0, 0, 0, 0, 2]);
  expect(cleanOffsets([0, 0, 0, 0, 0, 0])).toBeNull();
  expect(cleanOffsets([0, '1.6', 99, -99])).toEqual([0, 2, 10, -10]);
  expect(cleanOffsets([1, 'x'])).toEqual([1, 0]);
  expect(cleanOffsets(new Array(9).fill(1))).toBeNull();
  expect(cleanOffsets(null)).toBeNull();
  expect(cleanOffsets('2')).toBeNull();
});

test('compares shifts including per-string offsets', () => {
  expect(sameShift({ frets: 2, offsets: null }, { frets: 2, offsets: null })).toBe(true);
  expect(sameShift({ frets: 0, offsets: [0, 0, 0, 0, 0, 2] }, { frets: 0, offsets: [0, 0, 0, 0, 0, 2] })).toBe(true);
  expect(sameShift({ frets: 0, offsets: [0, 0, 0, 0, 0, 2] }, { frets: 0, offsets: null })).toBe(false);
  expect(sameShift({ frets: 1, offsets: null }, { frets: 2, offsets: null })).toBe(false);
});
