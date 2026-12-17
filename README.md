# Tab Transposer

Chrome extension that moves the fret numbers in guitar tabs up or down, right on
the page. Open the popup and use − / + to move ½ step (one fret) at a time, up to
5 steps either way. The toolbar icon turns orange and shows the step count while
a page is transposed. Reloading the page resets it.

- Only tab staves (`e|---3---|` lines) change. Chords, lyrics and notes don't.
- Strings stay aligned when frets go from one digit to two (8 → 10).
- Frets that would go below 0 jump up an octave (−1 → 11); the popup says how many.
- The highlighter button in the popup's header briefly highlights every fret that
  moved (octave jumps in red). Press `H` for the same.
- The switch in the header turns this page's transposition off and on again
  without losing the setting, to compare against the tab as written.
- **Ignore 6th string** leaves the low string as written, e.g. to play a drop D
  tab on a guitar in D standard (+1 step, 6th string ignored). Follow Riff (below)
  can move each string separately, so it handles drop and open tunings for you.
- Click the number, or press `0`, to reset. Arrow keys and +/− work too.

## Follow Riff

Click **Follow Riff's tuning…** in the popup and allow access to all sites. From then on,
whenever a page that's saved in [Riff](../../riff-app) finishes loading, the extension
asks Riff how far to shift it so it matches the **Tuned to** tuning set in Riff's sidebar,
and transposes it automatically. Riff gives a shift per string, so a Standard tab opened
while you're in Drop D gets just its 6th string moved up a step (the badge shows `*` when
only some strings moved). The popup's − / + still move every string on top of that, and
resetting (click the number or press `0`) puts the tab back as written. The tooltip says
why. Turning it on applies it to the open tab right away. Turn it off from the popup.

## Development

```sh
bun install
bun run dev        # WXT dev mode
bun run test       # unit tests for detection, transposition and formatting
bun run build      # then load .output/chrome-mv3/ unpacked in chrome://extensions
bun run icons      # regenerate toolbar icons
```
