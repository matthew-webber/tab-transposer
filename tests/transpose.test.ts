import { expect, test } from 'bun:test';
import { detectBlocks } from '../lib/tab-detect.ts';
import { shiftFret, stringShifts, tokenize, transposeBodies } from '../lib/transpose.ts';

const INTRO = [
  'e|-----------------------------------------------------------------|',
  'B|-----------------------------------------------------------------|',
  'G|--666666666666---------------------------------------------------|',
  'D|--666666666666----888888888888-----44444444444----6666666666-----|',
  'A|--444444444444----888888888888-----44444444444----6666666666-----|',
  'E|-----------------666666666666-----22222222222----4444444444------|',
];

const transpose = (lines: string[], frets: number) => {
  const [block] = detectBlocks(lines.join('\n'));
  const { bodies, marks } = transposeBodies(block.lines.map((l) => l.body), frets);
  return { lines: bodies.map((b, i) => block.lines[i].prefix + b), bodies, marks };
};

test('repeated digits are separate strums; pairs up to 24 are one fret', () => {
  expect(tokenize('--6666--').map((t) => t.value)).toEqual([6, 6, 6, 6]);
  expect(tokenize('--12--3h5--22--').map((t) => t.value)).toEqual([12, 3, 5, 22]);
  expect(tokenize('1210').map((t) => t.value)).toEqual([12, 10]);
  expect(tokenize('-35-').map((t) => t.value)).toEqual([3, 5]);
  expect(tokenize('-05-').map((t) => t.value)).toEqual([0, 5]);
});

test('zero is a no-op', () => {
  expect(transpose(INTRO, 0).lines).toEqual(INTRO);
});

test('single-digit results keep the exact layout', () => {
  const { lines } = transpose(INTRO, 1);
  expect(lines[3]).toBe('D|--777777777777----999999999999-----55555555555----7777777777-----|');
  expect(lines[5]).toBe('E|-----------------777777777777-----33333333333----5555555555------|');
  expect(lines.map((l) => l.length)).toEqual(INTRO.map((l) => l.length));
});

test('widening frets separates strums and pads the other strings', () => {
  const lines = transpose(['e|--8-----|', 'B|--6-----|', 'G|--7-----|', 'D|--------|'], 2).lines;
  expect(lines).toEqual(['e|--10-----|', 'B|--8------|', 'G|--9------|', 'D|---------|']);

  const strums = transpose(['e|-------|', 'B|-------|', 'G|--888--|', 'D|--666--|'], 2).lines;
  expect(strums).toEqual(['e|------------|', 'B|------------|', 'G|--10-10-10--|', 'D|--8--8--8---|']);
});

test('every string stays the same length after transposing', () => {
  for (const frets of [-10, -3, 2, 4, 10]) {
    const lens = new Set(transpose(INTRO, frets).lines.map((l) => l.length));
    expect(lens.size).toBe(1);
  }
});

test('frets below zero move up an octave and are reported', () => {
  expect(shiftFret(0, -1)).toEqual({ value: 11, wrapped: true });
  expect(shiftFret(5, -2)).toEqual({ value: 3, wrapped: false });
  const { lines, marks } = transpose(['e|--0--3--|', 'B|--------|', 'G|--------|', 'D|--------|'], -2);
  expect(lines[0]).toBe('e|--10--1--|');
  expect(marks.filter((m) => m.wrapped)).toEqual([{ line: 0, col: 2, len: 2, wrapped: true }]);
});

test('narrowing frets drops the extra column', () => {
  const lines = transpose(['e|--10--|', 'B|--8---|', 'G|------|', 'D|------|'], -1).lines;
  expect(lines).toEqual(['e|--9--|', 'B|--7--|', 'G|-----|', 'D|-----|']);
});

test('the 6th string can be left alone, keeping columns aligned', () => {
  const drop = [
    'e|----------|',
    'B|----------|',
    'G|----------|',
    'D|------8---|',
    'A|---5------|',
    'D|--0---0---|',
  ];
  const [block] = detectBlocks(drop.join('\n'));
  const shifts = stringShifts(block.lines.length, 2, true);
  expect(shifts).toEqual([2, 2, 2, 2, 2, 0]);
  const { bodies } = transposeBodies(block.lines.map((l) => l.body), shifts);
  expect(bodies.map((b, i) => block.lines[i].prefix + b)).toEqual([
    'e|-----------|',
    'B|-----------|',
    'G|-----------|',
    'D|------10---|',
    'A|---7-------|',
    'D|--0---0----|',
  ]);
  // Bass staves have no 6th string.
  expect(stringShifts(4, 2, true)).toEqual([2, 2, 2, 2]);
});

test('per-string offsets retune single strings, e.g. a Standard tab played in Drop D', () => {
  const standard = [
    'e|----------|',
    'B|----------|',
    'G|----------|',
    'D|------7---|',
    'A|---5------|',
    'E|--3---8---|',
  ];
  const [block] = detectBlocks(standard.join('\n'));
  const shifts = stringShifts(block.lines.length, 0, false, [0, 0, 0, 0, 0, 2]);
  expect(shifts).toEqual([0, 0, 0, 0, 0, 2]);
  const { bodies } = transposeBodies(block.lines.map((l) => l.body), shifts);
  expect(bodies.map((b, i) => block.lines[i].prefix + b)).toEqual([
    'e|-----------|',
    'B|-----------|',
    'G|-----------|',
    'D|------7----|',
    'A|---5-------|',
    'E|--5---10---|',
  ]);
  // Offsets add to the − / + shift, and Ignore 6th string still holds it at 0.
  expect(stringShifts(6, 1, false, [0, 0, 0, 0, 0, 2])).toEqual([1, 1, 1, 1, 1, 3]);
  expect(stringShifts(6, 1, true, [0, 0, 0, 0, 0, 2])).toEqual([1, 1, 1, 1, 1, 0]);
  // Staves with a different string count (e.g. bass) only get the common shift.
  expect(stringShifts(4, 1, false, [0, 0, 0, 0, 0, 2])).toEqual([1, 1, 1, 1]);
});

test('every moved fret is marked where it ends up in the output', () => {
  const { bodies, marks } = transpose(['e|--8--3-|', 'B|--6----|', 'G|-----0-|', 'D|-------|'], 2);
  expect(bodies).toEqual(['--10--5-|', '--8-----|', '------2-|', '--------|']);
  // Each mark covers exactly the new number, after any realignment.
  const marked = marks.map((m) => `${m.line}:${bodies[m.line].slice(m.col, m.col + m.len)}`);
  expect(marked.sort()).toEqual(['0:10', '0:5', '1:8', '2:2']);
  expect(marks.every((m) => !m.wrapped)).toBe(true);
});

test('strings that do not move get no marks', () => {
  const lines = ['e|--3--|', 'B|--3--|', 'G|--3--|', 'D|--3--|', 'A|--3--|', 'E|--3--|'];
  const [block] = detectBlocks(lines.join('\n'));
  const { marks } = transposeBodies(block.lines.map((l) => l.body), stringShifts(6, 1, true));
  expect(marks.map((m) => m.line)).toEqual([0, 1, 2, 3, 4]);
  expect(transposeBodies(['--3--', '--3--'], 0).marks).toEqual([]);
});

test('strings that end early (ragged staves) are left alone past their end', () => {
  const { bodies } = transposeBodies(['--8--9--', '--8--', '--8--9--', '--8--9--'], 2);
  expect(bodies).toEqual(['--10--11--', '--10--', '--10--11--', '--10--11--']);
});
