# CLAUDE.md

## Project

WXT + React 19 extension. Transposes the fret numbers in guitar tab staves on
the current page (e.g. Ultimate Guitar) by ½-step (1 fret) increments, ±5 steps.
Only stave lines change; chords, lyrics and prose are left alone. State is
per page load: a refresh or SPA navigation resets it.

## Commands

Package manager: bun. Run `bun run compile`, `bun run test`, and `bun run build`
for relevant code changes. `bun run dev` starts WXT. `bun run icons` regenerates
`public/icon*/`. Generated `.wxt/` and `.output/` files must not be edited. Load
`.output/chrome-mv3/` in Chrome.

## Architecture and constraints

- `lib/tab-detect.ts`: pure. Finds stave blocks (≥4 consecutive lines with a
  string label and/or bar and a dash-heavy body of tab characters only). Notes
  after the closing bar (`|    4 Times`, `|x4`) are cut off the body and left
  alone.
- `lib/transpose.ts`: pure. Tokenizes frets (repeated digits like `6666` are
  separate strums; pairs ≤24 are one fret), shifts them (below 0 → +12, reported
  as wrapped), and realigns columns across strings when widths change.
  Always transpose from the original text, never from a previous result.
  Reports a mark (position, wrapped or not) for every fret that moved.
  Shifts can be per string: `frets` plus optional per-string `offsets` (1st
  string first, only for blocks with that many lines); "Ignore 6th string"
  holds line 6 of a block at 0.
- `entrypoints/content.ts`: runtime-registered, injected by the popup, guarded
  against double injection. Edits only text-node data with `replaceData` (no
  element changes, so React-rendered pages survive) and restores exact
  originals. Moved frets are kept as live ranges and shown with the CSS Custom
  Highlight API only when the popup asks to `flash` them. A MutationObserver
  re-applies after re-renders; it is disconnected during our own writes. It owns
  all per-page state (settings, the on/off `enabled` switch, and the `riff`
  record of a shift Riff applied), resets it on SPA navigation before
  answering any message, and broadcasts every change to the background and popup.
  A copy orphaned by an extension reload restores the page and stops.
- `entrypoints/background.ts`: keeps no per-page state (the MV3 worker is
  stopped when idle). Badge, icon and tooltip come from `lib/action.ts`. On each
  load or URL change it `peek`s the content script (none means a fresh page) and,
  with "Follow Riff" on, asks the Riff app (`lib/riff.ts`,
  `GET http://127.0.0.1:47813/api/transpose`) unless the content script's `riff`
  record says this page was done, then injects and sends `set` when Riff's shift
  moves anything. Chrome reports "loading" for SPA and hash navigations too, so
  never treat "loading" as a lost content script.
  Riff does all the tuning math and returns `strings` (per-string frets, 1st string
  first) plus `frets` when they're all equal; `splitShifts` turns that into the
  common `frets` and per-string `offsets`.
- `entrypoints/popup/App.tsx`: header (wordmark, highlight button, on/off
  switch), − value + control and the "Ignore 6th string" checkbox (per page,
  like the shift). − / + move `frets` and keep `offsets`; reset clears both.
  Off keeps the settings and disables the controls. The content script is the
  source of truth; the popup also follows its broadcasts while open.

Keep the minimal activeTab + scripting permissions with no required host
permissions or declared content scripts. "Follow Riff" is the only thing that
uses the optional `http(s)://*/*` host permission, which the popup requests. Units: state is stored in frets; the UI shows steps
(`lib/steps.ts`). Live DOM checks are still needed when changing detection or
DOM-editing code. Unit tests don't cover the DOM.
