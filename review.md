# Code Review: Vim Markers (`vim-markers`)

## Executive Summary

**Vim Markers** is a remarkably clean, focused, zero-dependency Obsidian plugin (~520 lines of hand-written JS and ~60 lines of CSS). The architecture is thoughtful: it uses a zero-width CodeMirror 6 gutter so line numbers never shift, maps `RangeSet` positions synchronously on edits to avoid flicker, stores marks in vault-local storage to avoid sync conflicts, uses non-enumerable stand-in objects for cross-note global marks, and adopts Obsidian's modern declarative `PluginSettingTab` API (`getSettingDefinitions`).

Before publishing to the Obsidian community plugin directory, however, there are **several concrete bugs and edge cases** worth fixing—most notably a startup race that can wipe saved marks, character-class regex bugs that can crash `createExtension`/`onload`, an out-of-bounds `doc.line()` crash during note switches, a fragile `MarkSync` re-attachment condition, modern CSS color-space parsing bugs in the color picker, and a `minAppVersion` (`1.16.0`) that appears stricter than the APIs actually used.

---

## What's Done Well

- **Zero-dependency, auditable codebase:** Shipping plain, readable CommonJS in `main.js` with no bundler bloat makes the plugin trivial to inspect and audit during Obsidian's community review.
- **Zero-layout-shift gutter design (`styles.css`):** Setting `.vim-markers-gutter { width: 0 }` with an absolutely positioned `.vim-markers-anchor` and using CSS logical properties (`inset-inline-end`, `inset-inline`, `margin-inline-start`, `margin-block`) handles headings and RTL layouts cleanly.
- **Flicker-free edit tracking (`main.js:76-89`):** Mapping `markersField` via `markers.map(transaction.changes)` during transactions keeps gutter markers aligned immediately as the user edits, while `RangeSet.eq` avoids unnecessary dispatches when nothing changed.
- **Smart persistence choice (`main.js:482-492`):** Storing marks in `app.saveLocalStorage` rather than `data.json` keeps device-local navigation state out of synced vault settings.
- **Clean cross-file stand-in trick (`main.js:178-192`):** Defining cross-note global marks as non-enumerable properties lets Vim resolve them by name while keeping them hidden from `Object.keys(marks)` and `buildMarkers`.
- **Modern Obsidian APIs & release hygiene:** Uses `getSettingDefinitions()` for native settings search integration, keeps UI strings in sentence case, and includes Sigstore artifact attestation (`actions/attest@v4`) plus a tag/manifest version check in `.github/workflows/release.yml`.

---

## High-Priority Issues (Bugs, Crashes & Data Loss Risks)

### H1. Startup race between `markWatcher` and `onLayoutReady` can wipe saved marks
- **Location:** `main.js:455-466`, `main.js:198`, `main.js:482-492`
- **Issue:** `onload()` registers `this.editorExtension` immediately, while saved marks are loaded asynchronously inside `this.app.workspace.onLayoutReady(...)`. If an editor attaches and triggers `MarkSync.sync()` with any mark present (for example, from quick user input, a `.vimrc` plugin, or visual marks `<`/`>`) **before** `onLayoutReady` populates `this.marks`, `MarkSync.sync()` calls `plugin.saveMarks()` with an incomplete `this.marks` set. That overwrites `localStorage`, permanently erasing all previously saved marks before `loadLocalStorage` even reads them.
- **Fix:** Track a `marksLoaded = false` flag on the plugin. Do not run `MarkSync.sync()` (or allow `saveMarks()`) until `onLayoutReady` finishes loading `this.marks` and sets `marksLoaded = true`, at which point `this.refreshEditors()` runs the initial sync.

### H2. Character-class regex construction crashes or silently breaks tracking despite passing validation
- **Location:** `main.js:213-216`, `main.js:355-361`, `main.js:455-457`
- **Issue:** `VimMarkersSettingTab`'s `validate` checks ``new RegExp(`^[${value}]$`)`` on each field independently, but `createExtension` concatenates both raw strings into a single character class:
  ```js
  const isGlobal = new RegExp(`^[${settings.globalMarks}]$`);
  const isTracked = new RegExp(`^[${settings.localMarks}${settings.globalMarks}]$`);
  ```
  Several inputs pass `validate()` individually yet break `isTracked` or behave unexpectedly:
  1. **Cross-field range crash:** `localMarks = "a-"` and `globalMarks = "A-Z"` both validate (`^[a-]$` and `^[A-Z]$` are valid), but `^[a-A-Z]$` throws `SyntaxError: Range out of order in character class`. The same happens for `localMarks = "a"` and `globalMarks = "-0"` (`^[a-0]$`).
  2. **Premature `]` closure:** If a user adds `[]` (Vim's last-change marks `'[` and `']`), `localMarks = "a-z[]"` passes `validate()` because `[a-z[]` is a valid class followed by literal `]`. The resulting regex `^[a-z[]A-Z]$` stops matching single-character marks altogether (`isTracked.test("a") === false`).
  3. **Silent negation:** Leading `^` (e.g., `^a-z` to include Vim's insert-mode mark `^`) silently negates the character class instead of matching literal `^`.
  4. **Unrecoverable crash on corrupted `data.json`:** `onload()` calls `createExtension(this)` on line 455 *before* `this.addSettingTab(...)` on line 457 with no `try/catch`. An invalid value in `data.json` prevents the plugin from loading and hides the settings tab needed to fix it.
- **Fix:**
  - Parse character/range specs explicitly into a `Set` of characters (supporting literal `-`, `]`, `^`, `\`, and `a-z` ranges) instead of interpolating raw user strings into `new RegExp(...)`, **or** at minimum keep `isLocal` and `isGlobal` as separate matchers (`isTracked(ch) = isLocal(ch) || isGlobal(ch)`), escape `]`/`^`/`\`, and wrap regex compilation in a fallback to `DEFAULT_SETTINGS`.
  - Also register `this.addSettingTab(...)` even if settings fall back to defaults.

### H3. Unchecked `view.state.doc.line(position.line + 1)` crashes during note switches
- **Location:** `main.js:91-97`, `main.js:244-258`
- **Issue:** Look at `refresh()` lines 244–258:
  ```js
  // While a tab switches notes, the old note's marks are briefly still here.
  if (markSync && markSync.file === file) {
    markSync.sync(isTracked, isGlobal);
  }

  const markers = buildMarkers(view, vim?.marks ?? {}, isTracked, isGlobal, settings);
  ```
  When switching from a longer note (e.g. a mark on line 80) to a shorter note (e.g. 10 lines) in the same tab, `markSync.sync` is rightly skipped while `markSync.file !== file`—**but `buildMarkers` still runs immediately afterward against the old `vim.marks` and the new `view.state.doc`**. Calling `view.state.doc.line(position.line + 1)` then throws `RangeError: Invalid line number`. Even when the new note is longer, stale marks from the previous note briefly flash in the new note's gutter.
- **Fix:**
  1. Skip `buildMarkers` (or pass `{}`) when `markSync && markSync.file !== file`.
  2. Inside `buildMarkers`, check `isTracked.test(name)` *before* calling `marks[name]?.find?.()`, and guard `position.line >= 0 && position.line < view.state.doc.lines`.

### H4. `MarkSync` re-attachment on note switch (`markSync?.vim !== vim`) is fragile and skips `destroy()`
- **Location:** `main.js:236-247`
- **Issue:** `refresh()` only constructs a new `MarkSync` when `markSync?.vim !== vim`:
  ```js
  if (markSync?.vim !== vim) {
    markSync = vim && file ? new MarkSync(plugin, view, vim, file) : undefined;
  }
  if (markSync && markSync.file === file) {
    markSync.sync(isTracked, isGlobal);
  }
  ```
  There are two hazards here:
  1. **Permanent stall if `vim` updates before `editorInfoField` (or if `vim` is reused across a note switch):** If `vim` becomes the new instance while `file` is still the old note, `markSync` is constructed with `(newVim, oldFile)`. Once `file` updates to `newFile`, `markSync.vim === vim` is true, so `markSync` is never recreated, and `markSync.file === file` stays `false` permanently for that tab.
  2. **Missing `markSync?.destroy()` on replacement:** Whenever `markSync` is replaced or cleared (e.g., Vim mode toggled off or `vim` swapped), the previous `markSync.destroy()` is not called, leaving any cross-file stand-ins attached to the previous `vim.marks`.
- **Fix:** Call `markSync?.destroy()` before reassigning `markSync`, and track `(vim, file)` transitions explicitly (for example, resetting `markSync` when `vim` changes *or* once the document/file finishes switching without relying on `vim` always changing strictly after `editorInfoField`).

### H5. Color picker resolution breaks or crashes on modern CSS color spaces
- **Location:** `main.js:337-345`
- **Issue:**
  ```js
  const probe = plugin.app.workspace.containerEl.createDiv();
  probe.style.color = plugin.settings[key];
  const [r, g, b] = getComputedStyle(probe)
    .color.match(/[\d.]+/g)
    .map(Number);
  probe.remove();
  ```
  In modern Chromium/Electron (which Obsidian runs on), `getComputedStyle(probe).color` preserves CSS Color 4 formats instead of converting everything to `rgb(...)`:
  - `oklch(0.65 0.2 250)` → extracts `[0.65, 0.2, 250]` and passes them as 0–255 RGB values (`#0100fa`).
  - `color(display-p3 1 0.5 0)` → matches the `3` in `p3`, producing `[3, 1, 0.5]`!
  - `color(srgb 0.8 0.2 0.1)` → passes 0–1 floats as 0–255 channels (near black).
  - `lab(50 -20 30)` → drops the minus sign and misinterprets Lab channels as RGB.
  - If `getComputedStyle(probe).color` ever fails to match a digit (empty string or unexpected keyword), `.match(...)` returns `null`, throwing a `TypeError` **before** `probe.remove()` executes, leaking the detached probe `<div>` into `workspace.containerEl`.
- **Fix:** Resolve the computed CSS color in a `try { ... } finally { probe.remove(); }` block, then rasterize that resolved string onto a 1×1 `<canvas>` 2D context (`ctx.fillStyle = computed; ctx.fillRect(0, 0, 1, 1); const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;`). Canvas 2D reliably converts any CSS Color 4 color space (`oklch`, `lab`, `display-p3`, `color-mix`, `hsl`, `var(...)`) into exact 0–255 sRGB bytes.

---

## Medium-Priority Issues (UX, Edge Cases & Robustness)

### M1. Color text field and color picker get out of sync, and `this.update()` closes/detaches the picker
- **Location:** `main.js:328-352`
- **Issue:**
  - Typing a new color into the text field (`addText(...).onChange(...)`) never updates the adjacent color picker swatch until the settings tab is reopened.
  - Dragging the color picker (`picker.onChange`) calls `this.update()`, which re-renders the settings tab DOM on every color change—tearing down the active `<input type="color">` element while the user is interacting with the native color popover.
  - `text.onChange((value) => plugin.updateSetting(key, value))` also leaves an unhandled promise (flagged by `@typescript-eslint/no-floating-promises` / `eslint-plugin-obsidianmd`).
- **Fix:** Capture references to both `text` and `picker` inside `render`: update `text.setValue(value)` when the picker changes (without calling `this.update()`), and update `picker.setValueRgb(resolveRgb(value))` when the text changes.

### M2. `openMark` edge cases: Reading View, out-of-bounds positions, focus, and side-effecting `find()`
- **Location:** `main.js:178-192`, `main.js:498-511`
- **Issue:**
  1. **Reading View leaves:** If the target note is already open in **Reading View** (or if Obsidian's *Default view for new tabs* is set to Reading View when opening a closed note), `leaf.openFile(file, { active: true })` leaves the tab in Reading View. `editor?.setCursor(position)` updates the hidden editor without scrolling Reading View or putting the user into Vim editing mode. Preferring an editing-mode leaf (`leaf.getViewState().state?.mode === "source"`) and passing `{ active: true, state: { mode: "source" } }` (or `eState: { line: position.line }`) prevents landing on an unscrolled read-only view.
  2. **Out-of-bounds positions:** If the target note was shortened outside Obsidian, `editor?.setCursor(position)` and `editor?.scrollIntoView({ from: position, to: position }, true)` receive a stale `line`/`ch` beyond the document bounds. Clamping `line` and `ch` against `editor.lastLine()` and `editor.getLine(line).length` avoids unexpected errors or mis-scrolling.
  3. **Focus:** Calling `editor?.focus()` after `openFile` ensures keyboard focus lands in the editor when jumping to an already-open split or popout window.
  4. **Unhandled promise rejection:** `void plugin.openMark(saved)` swallows/surfaces rejections if `openFile` fails (e.g., race with a file deletion). Attach `.catch(...)` or handle errors inside `openMark`.
  5. **Inherent trade-off of side-effecting `find()`:** Because navigation happens inside `marks[name].find()`, *any* Vim operation that queries a cross-file global mark (including visual motions like `v'A`, operator-pending motions like `d'A`/`y'A`, or another plugin inspecting `vim.marks[name].find()`) will switch files. Consider documenting this alongside the existing `'` vs `` ` `` limitation in `README.md`.

### M3. Marks on externally shortened lines vanish silently instead of clamping (and contradict README)
- **Location:** `main.js:169-175`, `README.md:50`
- **Issue:** `README.md` states: *"If a note is edited outside Obsidian, its marks keep their old line numbers."* However, in `MarkSync.sync`:
  ```js
  if (
    position.line >= doc.lines ||
    position.ch > doc.line(position.line + 1).length
  ) {
    continue;
  }
  ```
  If a marked line is shortened outside Obsidian by even one character so that `position.ch > line.length`, the mark is skipped indefinitely. It never renders in the gutter and cannot be jumped to inside its own note, yet it remains in `plugin.marks` and `localStorage` forever—and if it is a global mark, jumping to it from *other* notes still works while jumping to it inside its *own* note does nothing.
- **Fix:** Once the note has finished loading (distinguishing an unloaded/empty transient buffer from a loaded note, e.g. via `doc.length > 0` or after file load), clamp `ch` to `doc.line(position.line + 1).length` when `position.line < doc.lines` so marks survive line edits outside Obsidian.

### M4. `position: "replace"` shows nothing when line numbers are off, and `position: "right"` overlaps text
- **Location:** `main.js:283-293`, `styles.css:10-31`, `README.md:35`
- **Issue:**
  - `position: "replace"` relies exclusively on CodeMirror's `lineNumberMarkers` facet, which only renders when Obsidian's **Show line numbers** gutter is active. When line numbers are turned off, no markers appear anywhere, with no warning in the settings UI or README.
  - `position: "right"` with line numbers turned off collapses `.cm-gutters` to `margin: 0` (`styles.css:10-14`) and positions `.vim-markers-anchor.is-right` to the right (`inset-inline: var(--vim-markers-offset) auto`), drawing the marker directly on top of the beginning of the line's text.
  - In `position: "replace"`, the **Offset** description (*"Gap from the line number, in pixels."*) is misleading because the line number is replaced; `offset` instead acts as distance from the `.cm-gutterElement` padding-box edge.
- **Fix:** Document the "Show line numbers" dependency for `replace` (or fall back to `markerGutter` when line numbers are off), and clarify the behavior of `right` / `offset` when line numbers are disabled or replaced.

### M5. Inline font styles on `.vim-markers-label` prevent CSS snippet overrides
- **Location:** `main.js:66-69`, `README.md:44`
- **Issue:** `README.md` advises users: *"To style markers from a CSS snippet, use the `.vim-markers-label` class, with `.is-local` or `.is-global`."* However, `VimMarker.toDOM()` assigns `fontFamily`, `fontSize`, and `fontWeight` as **inline styles** on every `.vim-markers-label` (even at default settings: `inherit`, `inherit`, `700`). Inline styles beat external CSS snippets unless the user adds `!important`.
- **Fix:** Pass `fontFamily`, `fontSize`, and `fontWeight` via CSS custom properties (e.g., `--vim-markers-font-family`, `--vim-markers-font-size`, `--vim-markers-font-weight`) set on `.vim-markers-anchor` and read by `.vim-markers-label` in `styles.css`, just like `--vim-markers-color` and `--vim-markers-text-color` already are. That keeps defaults working while letting CSS snippets override them naturally.

### M6. Nested editors (e.g. Live Preview table cells) still mount the gutter and run `buildMarkers`
- **Location:** `main.js:238-258`, `main.js:277-294`
- **Issue:** Line 239 intentionally skips `MarkSync` for nested editors such as Live Preview table cells (`const file = info?.editor?.cm === view ? info.file : null;`), noting *"their lines aren't the note's."* However:
  1. `buildMarkers` and `view.dispatch({ effects: setMarkers.of(markers) })` still run inside nested editors (`info && info.editor?.cm !== view`), so marks set inside a table cell still attempt to render in the table cell's gutter.
  2. `markerGutter` is still attached to every nested CM6 `EditorView`, creating an unnecessary `.cm-gutters > .vim-markers-gutter` container in every table cell (which can also pick up theme borders/padding on `.cm-gutters`).
- **Fix:** Distinguish standalone/canvas editors from nested editors (`const isNested = info && info.editor?.cm !== view;`) and bail out of `refresh()` (without running `buildMarkers`) for nested editors.

### M7. Missing defensive guards for external data, Vim internals, and local→global transitions
- **Location:** `main.js:93`, `main.js:121`, `main.js:131`, `main.js:164-175`, `main.js:204`, `main.js:236`, `main.js:284-293`, `main.js:461-465`
- **Issue:**
  1. **Unknown `settings.position`:** If `data.json` contains an invalid `position`, `{ left, right, replace }[settings.position]` evaluates to `undefined`, and passing `undefined` in a CodeMirror extension array throws inside CM6's extension flattener. Add `?? Prec.highest(markerGutter)`.
  2. **Corrupted `localStorage`:** `loadLocalStorage` is iterated assuming an array of valid `{ name, path, line, ch }` objects. Non-array data, `null` entries, or negative/non-integer `line`/`ch` will throw inside `onLayoutReady` (preventing `rename`/`delete` listeners from registering) or later inside `doc.line(position.line + 1)`.
  3. **Optional chaining on Vim internals:** `adapter?.state.vim` (`main.js:236`) throws if `adapter` exists without `.state`; `this.vim.marks` (`main.js:121`, `204`) and `mark.find()` (`main.js:93`, `131`) assume `.marks` and `.find` are always defined. Prefer `adapter?.state?.vim`, `if (!marks) return`, and `mark?.find?.()`.
  4. **Local → Global promotion duplicates:** If a mark name (e.g., `a`) exists locally in Note 1 and Note 2 and the user moves `a` from `localMarks` to `globalMarks`, `plugin.marks` retains both entries. In `MarkSync` Loop 3 (`main.js:165-195`), iteration order can install Note 1's stand-in inside Note 2 and skip Note 2's own mark. Deduplicating global marks when loading or changing settings avoids inconsistent behavior.

---

## Low-Priority Issues (Performance, Styling & Code Quality)

### L1. Uncoalesced refreshes and un-debounced writes on every keystroke / unrelated vault event
- **Location:** `main.js:198`, `main.js:225`, `main.js:256-258`, `main.js:263`, `main.js:468-476`, `main.js:513-518`
- **Issue:**
  1. `scheduleRefresh = () => queueMicrotask(refresh)` does not coalesce duplicate calls. A single `ma` triggers `"vim-command-done"`, `ViewPlugin.update`, `view.dispatch(setMarkers)` (which triggers `ViewPlugin.update` again), and `plugin.refreshEditors()` (which queues *another* microtask on the same editor)—running `refresh()` 3–4 times per command.
  2. Every keystroke before a mark on the same line (or any newline above a mark) updates `saved.position` (`moved = true`) and synchronously calls `plugin.saveMarks()`, serializing all vault marks to JSON and writing to `localStorage` on every keystroke.
  3. `vault.on("rename")` and `vault.on("delete")` unconditionally call `saveMarks()` (and `refreshEditors()` on delete) even when the renamed/deleted file has no marks—e.g., moving a folder of 200 images fires 200 synchronous `localStorage` writes.
  4. `updateSetting` writes `data.json` and calls `workspace.updateOptions()` on every slider tick and text keystroke with no debouncing (risking out-of-order `saveData` writes under rapid typing).
- **Fix:**
  - Coalesce `scheduleRefresh` with a boolean `scheduled` guard, and ignore self-dispatched `setMarkers`-only transactions in `ViewPlugin.update`.
  - Debounce `saveMarks()` (e.g., 500 ms) and flush any pending save in an `onunload()` method (and before window unload if desired).
  - Check whether any mark in `this.marks` references `file` in `vault.on("rename")` and `vault.on("delete")` before saving or refreshing.

### L2. Changing visual settings tears down and recreates `MarkSync` in every editor
- **Location:** `main.js:513-518`, `main.js:128-145`
- **Issue:** Every call to `updateSetting()` replaces `this.editorExtension[0] = createExtension(this)` and calls `this.app.workspace.updateOptions()`. That destroys and recreates `MarkSync` in all open editors. Because each new `MarkSync` starts with an empty `installed` map, every open editor re-detects its existing `vim.marks` as "newly set," deletes and re-adds every mark in `plugin.marks`, writes `localStorage`, and triggers a cascade of `refreshEditors()` calls (and bookmark churn across split panes showing the same note).
- **Fix:** Only call `workspace.updateOptions()` when `position` changes (or manage the gutter slot via a CodeMirror `Compartment`), and for visual/format/filter changes simply read `plugin.settings` (or compiled matchers stored on `plugin`) and call `plugin.refreshEditors()`.

### L3. Minor CSS resilience, `GutterMarker.eq`, and popout-window polish
- **Location:** `styles.css:2-4`, `styles.css:10-14`, `main.js:43-45`, `main.js:51-53`
- **Issue:**
  - `.vim-markers-gutter` sets `width: 0`, but themes that set `min-width` or `padding` on `.cm-gutter` can still give it width; adding `min-width: 0; padding: 0; border: 0;` makes zero-width more resilient. Similarly, `.cm-gutters:has(> .vim-markers-gutter:only-child)` only zeroes `margin: 0`—themes that style `.cm-gutters` with `padding` or `border-right` may still show an artifact when line numbers are off.
  - `VimMarker.eq(other)` (`main.js:43-45`) does not check `other instanceof VimMarker`. Adding that check is safer in `replace` mode if another extension also contributes to `lineNumberMarkers`.
  - `VimMarker.toDOM(view)` uses global `createSpan(...)`, which creates nodes in the main window's `document` rather than `view.dom.ownerDocument` for Obsidian popout windows (Chromium usually adopts them automatically, but using `view.dom.ownerDocument` avoids cross-document quirks).
  - In `main.js:69`, `label.style.cssText += settings.extraCss;` works when prior inline properties exist, but prefixing `";" + settings.extraCss` (only when `settings.extraCss` is non-empty) prevents accidental concatenation if earlier declarations are removed or moved to CSS variables.

### L4. Small edge cases & UX polish
- **Putting `<>` in `globalMarks`:** Adding `<>` to `localMarks` works nicely (as suggested in the settings description), but adding `<>` to `globalMarks` would make `gv` (reselect last visual selection) jump to whichever other note last used visual mode. Not a bug per se, just a subtle footgun.
- **Setting description punctuation:** Nearly all descriptions end with a period, except `Format` (`main.js:372`) and `Extra CSS` (`main.js:439`).
- **No automated checks or tests:** While zero-build JS is a strength, adding a minimal dev-only setup (or CI check) for `eslint-plugin-obsidianmd` and unit tests covering character-class parsing and `MarkSync` state transitions would catch regressions like H1–H4 automatically.

---

## Obsidian Community Plugin Readiness, Packaging & CI

1. **`manifest.json` — `minAppVersion: "1.16.0"` is likely too high:**
   - All public Obsidian APIs used in `main.js` predate `1.16.0`: `getSettingDefinitions()` / `setControlValue()` (`1.13.0`), `app.loadLocalStorage` / `app.saveLocalStorage` (`1.8.7`), `vault.getFileByPath` (`1.5.7`), and `editorInfoField` (`0.13.x`).
   - Setting `minAppVersion` to `"1.16.0"` blocks users on earlier stable releases (1.13–1.15) from installing the plugin. Unless a specific 1.16.0-only API or behavior is required, lower `minAppVersion` to the actual minimum tested version (e.g., `"1.13.0"`).
   - Optional: consider adding `authorUrl` to `manifest.json` linking to your GitHub profile or repository.
2. **`versions.json`:**
   - Not strictly required for an initial `0.1.0` submission, but recommended by Obsidian's submission guide before shipping future releases (especially if `minAppVersion` ever changes).
3. **`eslint-plugin-obsidianmd` automated review checks:**
   - Before submitting to `obsidianmd/obsidian-releases`, run Obsidian's official ESLint plugin (`eslint-plugin-obsidianmd`) against `main.js`—in particular to verify floating promises (`text.onChange` on line 334) and inline style usage (`main.js:66-69`).
4. **`.github/workflows/release.yml`:**
   - Triggering on `tags: ["*"]` runs the release workflow on *any* pushed tag; narrowing to semver tags (e.g., `"[0-9]+.[0-9]+.[0-9]+"`) avoids accidental runs on non-release tags.
   - Adding a quick syntax check (`node --check main.js`) before attesting and creating the draft release is a cheap safeguard.
5. **`README.md` accuracy:**
   - Update the CSS snippet note once inline font styles are moved to CSS variables (M5), clarify that externally shortened lines currently hide marks unless clamped (M3), and note that `Position: In place of the line number` requires Obsidian's *Show line numbers* setting (M4).

---

## Recommended Fix Order

1. **Prevent data loss & crashes first:** Guard `MarkSync` until `onLayoutReady` finishes (H1), fix character-class parsing/validation and `onload` resilience (H2), guard `buildMarkers` line bounds and note-switch transitions (H3, H4), and fix CSS Color 4 resolution via `<canvas>` (H5).
2. **Polish editor & settings UX:** Sync the color text input and picker without calling `this.update()` (M1), handle Reading View / bounds / focus in `openMark` (M2), move inline font styles to CSS custom properties (M5), skip nested table-cell editors (M6), and clamp `ch` on externally edited lines (M3).
3. **Optimize & prepare for store submission:** Coalesce refreshes and debounce `saveMarks()` with `onunload()` flush (L1, L2), verify `minAppVersion` in `manifest.json`, and run `eslint-plugin-obsidianmd` before opening the `obsidian-releases` PR.
