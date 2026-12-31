# scratchy developer guide

How scratchy is put together, how to build and test it, and what other
projects (the website, denr) rely on. For using the package, see README.md.

## 1. The big picture

scratchy is three things built from one repository:

```
                 ┌──────────────── R package (R/, inst/) ────────────────┐
 ggplot2, base   │ as_excalidraw() → exc_scene (Excalidraw JSON in R)    │
 graphics, R  ──▶│ native renderer: rough.js in V8 + grid → PNG/SVG/PDF   │
 code            │ excalidraw() htmlwidget ──┐                            │
                 └───────────────────────────┼────────────────────────────┘
                                             ▼
                 srcjs/  ──esbuild──▶  inst/htmlwidgets/lib/excalidraw-widget/
                 Scratchy.mount(el, opts) → controller   (one editor core)
                          │                         │
                          ▼                         ▼
          site-dist/ (GitHub Pages, no R)     denr's Sketch panel (webR)
```

- **The R package** keeps scenes as Excalidraw's own JSON, converts plots by
  capturing them with svglite, and renders without a browser using rough.js
  inside V8 (also under webR: V8 there runs on the browser's own engine).
- **The editor bundle** is the real `@excalidraw/excalidraw` plus
  scratchy's sidebar (stickers, people, presets, Mermaid, exports). It is
  built once and committed, so installing the R package needs no Node.
- **The website** (`site/`, built into `site-dist/`) and **denr** load that
  same bundle and call `Scratchy.mount()`.

## 2. Repository map

```
R/                      the package (see section 3)
inst/
  htmlwidgets/          the htmlwidget binding and, under lib/, the BUILT editor bundle
  js/                   rough.js, perfect-freehand, lz-string, exc-shapes.js (native renderer, V8)
                        and peeps.js (BUILT: DiceBear for V8)
  fonts/, stickers/     bundled fonts and sticker libraries (stickers/index.json is BUILT)
  quarto/, templates/   the Quarto slide format and template examples
srcjs/                  the browser code (not in the R build)
  src/index.js          bundle entry: exports, globalThis.Scratchy
  src/core/             mount.jsx, scene.js, export.js, mermaid.js, files.js, search.js,
                        math.js (MathJax equations); diagram/ (two-way Mermaid)
  src/extras/           sidebar.jsx, restyle.js (+ presets.json, BUILT from R), animate.js,
                        obsidian.js, assets.js (stickers, Open Peeps)
  src/bridges/          htmlwidget.js (Shiny proxy), headless.js (chromote helpers)
  src/workspace/        the website's boards, projects and slides (section 5; site only)
  src/peeps.js          DiceBear bundle for R's V8
  test/                 node:test unit tests; fixtures/ written by R (make-fixtures.R)
  test-e2e/e2e.mjs      Playwright tests of the website; workspace/ and projects/ hold
                        the workspace and project suites
  tools/build-site.mjs  builds site-dist/
  tools/sync-bridge.mjs copies the tab-pairing protocol from rumb
site/                   the website's own files (page template, app.js, sw.template.js, icons)
data-raw/               scripts that fetch assets and write generated data (extras-json.R)
tests/testthat/         R tests
.github/workflows/      R-CMD-check, js (unit, bundle check, e2e), pages
```

Never edit by hand: `inst/htmlwidgets/lib/**`, `inst/js/peeps.js`,
`inst/stickers/index.json`, `srcjs/src/extras/presets.json`, `site-dist/**`.

## 3. The R side

| Area | Files |
|---|---|
| Scene model, JSON and file formats | `scene.R`, `elements.R`, `style.R`, `io-json.R`, `io-obsidian.R`, `io-embed.R` |
| Native renderer | `v8.R` (one V8 context), `render.R`, `render-text.R`, `save.R`, `animate.R` |
| Plots to scenes | `gg-convert.R` (svglite capture → elements), `gg-theme.R`, `sketch.R`, `annotate.R` |
| Editor, Shiny, gadget | `widget.R` |
| Headless Chrome (Mermaid, equations, exact exports, GIFs, slides) | `chrome.R` (`exc_mermaid()` tags diagrams like the editor, so they stay two-way) |
| Website projects and R chunks | `project.R` (`read_scratchy_project()`), `connect.R` (`scratchy_connect()`: runs the website's R chunks in this R session) |
| Extras | `stickers.R`, `templates.R`, `d2.R`, `slides.R`, `pptx.R`, `app.R` (Sketch Studio) |

Fonts are registered with systemfonts in `.onLoad`; all text is measured with
textshaping, so a scene's text boxes match the editor's.

## 4. The bridge: htmlwidgets

`excalidraw()` sends `x = { scene, mode, theme, grid, zen, debounce, extras }`.
`inst/htmlwidgets/excalidraw.js` waits for the ES-module bundle and calls
`scratchyLib.render(el, x)`, which is `mount()` plus the Shiny proxy
(`bridges/htmlwidget.js`). With `extras = TRUE`, R also attaches
`inst/stickers` as the dependency `scratchy-stickers-<version>`, which the
bundle finds next to its own folder.

Shiny messages arrive as `{ id, method, args }` on `scratchy-proxy`
(`update`, `add`, `replaceChart`, `scrollTo`, `set`, `reset`, `export`,
`mermaid`); results come back as `input$<id>_scene`, `_selection`, `_export`
and `_mermaid`.

## 5. The browser side

`mount(el, opts)` renders the editor into `el` and returns a controller:

| Member | What it does |
|---|---|
| `ready` | promise, resolves when the editor can be changed |
| `api` | Excalidraw's own imperative API |
| `getScene()` / `getSceneData()` | the drawing as `.excalidraw` JSON text / `{ elements, appState, files }` |
| `setScene(scene, { keepAppState })` | replace the drawing |
| `add(scene, { placement: "right" })` | add elements (and files) |
| `replaceChart(scene, chartId)` | swap a generated chart, keeping hand drawings |
| `set({ theme, viewMode, zen, grid, background })` | view settings |
| `export({ type: "png" \| "svg", scale, embed, as: "blob" })` | an image |
| `mermaid(code)` | convert and add Mermaid |
| `refresh()` | after the element moved or was resized while hidden |
| `onChange(fn)` → unsubscribe; `destroy()` | |

Options: `scene`, `mode`, `theme`, `zen`, `grid`, `libraryItems`, `langCode`,
`name`, `debounce`, `onChange(json, data)`, `onSelection(ids)`,
`canvasActions` (`loadScene: false` hides Open), `menu` (plain
`{ label, onSelect, shortcut }` items for the main menu) and `extras` (`true`
or `{ stickers: URL, download(name, blob, info), fileName() }`).

`globalThis.Scratchy` (and the module's exports) also carry
`parseScene`, `exportScene`, `mermaidToScene`, `diagramFromMermaid`,
`codeToCanvas`, `settleDiagram` (the workspace lays a diagram out again
with it when a project save rewrites its code), `extras` (animateSvg,
to/fromObsidian, presets, restyleElements, sticker and Open Peeps helpers)
and `files` (`readDrawingFile`, `drawingBlob`, `isDrawingName`,
`drawingStem`).

The website (`site/app.js`) keeps drawings in IndexedDB (`scratchy`
database), opens and saves files with the File System Access API when the
browser has it (downloads otherwise), and registers `sw.js`, which caches
the core at install and the rest in the background.

The site's workspace is in `srcjs/src/workspace/`, bundled on its own into
`site-dist/workspace/` and never added to the R widget or denr:

- `index.js`: tabs, the All boards collection, history, trash, backups and
  side-by-side split view (two boards, keyboard commands and exports act on
  the focused pane). The theme is saved only once someone picks one
  (`themeChosen`); until then the site follows the browser. Each visited open tab keeps its own editor (and Undo);
  restored tabs mount lazily and closed ones are released. Selected boards
  in All boards can be assembled into a new slide deck.
- `dom.js`: the `el` and `html` helpers and the themed modals that replace
  `prompt()`.
- `reset.js`: **Reset browser…**, which deletes only scratchy's own storage
  (the `scratchy` database, `scratchy-*` caches, the service worker for the
  site's folder and `scratchy*` session keys), because the site shares its
  origin with denr. `site/app.js` offers it when the workspace can't start.
- `palette.js`: the command palette (Cmd/Ctrl+K) over boards, project slides,
  workspace actions and the tools sidebar's Mermaid, Equation and Export tabs.
- `search.js`: the search filters (`in:`, `folder:`, `label:`, `type:`,
  `pinned`, `updated:`) and their chips, and `searchBoards()`, on top of the
  ranked matching in `src/core/search.js` (exact title, prefix, in title, in
  text, then typos within a bounded Damerau-Levenshtein distance). The
  palette, All boards, the explorer, the filmstrip and the sticker sidebar all
  use it, so they rank the same way.
- `mirror.js`: optional folder mirroring with the File System Access API
  (Chrome and Edge). The directory handle is kept in IndexedDB; after a
  restart mirroring is paused until permission is granted again. It writes
  `projects/<title>--<id>/` (`project.md`, `canvases/`, `assets/`) and
  `boards/`, and never blocks saves or ZIP backups.
- `links.js`, `navigator.js`: board links (`scratchy://board/<id>`, the
  `#board=<id>` route), breadcrumbs, Alt+← and detail boards.
- `runtime/`: R chunks. `runner.js` runs a canvas's chunks in `webr.js`
  (webR, loaded on the first Run) or `local.js` (the user's R session through
  `scratchy_connect()`), and draws their output.
  `webr.js` takes R from `../denr/webr-<version>/` when denr is published
  beside the site with the same webR, and otherwise from webR's CDN. R's worker
  then runs under denr's address, so denr's service worker keeps its files, and
  R chunks run offline once denr has been opened. When you change
  `WEBR_VERSION`, change denr's and rumb's too, or each downloads its own.
- `bridge/`: *Send to story*. `story.js` pairs with a RUMB or Story Studio tab
  (or joins the room in `?bridge=<room>`), asks for its stories and sends the
  drawing as a `sketch` scene. `channel.js` is the protocol, and rumb has the
  copy to edit (its `src/core/bridge-channel.js`): change it there, then run
  `npm run sync-bridge`. scratchy lists no `actions`, so nobody offers to send
  it anything. A tab pairs with one other: when the other side is taken it
  answers `busy`, and the dialog shows `busyText()`.
- `storage.js`: the IndexedDB adapter (version 4). It keeps the legacy `kv`
  keys, migrates their drawing in one transaction, stores images once by
  SHA-256, and indexes boards by project, revisions by board and project
  versions by project. Every write checks revisions, so a stale window's edits
  become a recovered board or project instead of overwriting newer work.
- `backup.js`: workspace ZIPs, ordinary `.excalidraw` files plus a manifest
  that is fully validated before anything is imported.
- `projects/`: the explorer, master Markdown (`markdown.js`; hidden
  `scratchy:node`/`scratchy:block` comments give headings and blocks stable
  IDs; also Mermaid fences, pipe tables and callouts) and project rules
  (`manager.js`). The source editor has a Clean view that hides the ID
  comments and a split live slide preview. Source edits wait for an explicit
  Apply; canvas text flows back once native text editing finishes. A drawing
  change that leaves the master alone writes only that canvas; source and
  outline changes commit the whole project. Keep the revision checks, the
  node/block IDs and Excalidraw's `versionNonce` values when changing this.
- `presentations/`: slide frames (`layout.js`), the slideshow
  (`presenter.js`), the explorer's Slides filmstrip with drag reordering
  (`filmstrip.js`), PowerPoint and PDF export (`export.js`) and Quarto
  export (`quarto.js`: a ZIP with `slides.qmd` in the `excalidraw-revealjs`
  format, slide SVGs and the canvases). The exporters are dynamic chunks,
  cached in the service worker's background pass.

Portable project ZIPs and mirrored project folders are read in R by
`read_scratchy_project()` (`R/project.R`), which `exc_pptx()` and
`use_excalidraw_slides(project =)` accept.

[The project workflow and storage contract](dev/multi-board/projects-and-slides.md)
has the details; `dev/multi-board/roadmap.md` the next steps.

Additive mount options: `initialViewport: { scrollX, scrollY, zoom }` skips the
initial fit; `onStateChange({ elements, appState, files })` observes upstream
changes before the legacy element-version filter; `onLibraryChange(items)`
persists libraries in hosts that opt in; `onLinkOpen(link, { element, event,
ctrl })` sees links opened on the canvas and returns `true` when it handled one.
`scratchy://board/<id>` links never open a browser window, with or without a
handler. `controller.focusElement(id)` selects and scrolls to an element, and
`controller.setLink(id, link)` sets or clears one. `diagramSync: false` turns off
writing diagram edits back to their code. `controller.diagrams()` lists the
Mermaid diagrams in the drawing, `controller.selectedDiagram()` gives the one the
selection belongs to, and `controller.updateDiagram(id, code)` redraws one from
new code, keeping what was moved by hand. `controller.addStep({ fromId, side,
kind, at, diagramId })` adds a flowchart step (after a step, or at a point), and
`paletteStep(kind)` and `dropStep(kind, clientX, clientY)` do what the palette's
click and drop do; drops carry the type `application/x-scratchy-step`.
`stepHandles: false` hides the **+** buttons around a selected step.
`controller.template(id)` adds a built-in template (`process`, `cycle`,
`swimlanes`, `decision`, `timeline`, `org`, `mindmap`, `class`, `er`, `state`,
`table`; see
`srcjs/src/core/diagram/templates.js`). `controller.saveTemplate(name)` saves the
selection to Excalidraw's library as a template (its elements carry
`customData.scratchy.template`), `savedTemplates()` lists them,
`insertTemplate(id)` adds a copy with new element and diagram IDs, and
`removeTemplate(id)` deletes one. `controller.onLibraryChange(fn)` follows the
library. A flowchart line `%% scratchy-layout: cycle`, `lanes` or `tree` asks
for those layouts (`srcjs/src/core/diagram/arrange.js`). In a `tree` (the org
chart template) a step has one parent: a link drawn to a step that has one
replaces the old link (`oneParent()` in `sync.js`), and `rearrange()` lays the
tree out again after steps are added, removed or reconnected on the canvas.
Sequence diagrams don't use the converter's drawing: `parseSequence()`
(`srcjs/src/core/diagram/sequence.js`) reads the code line by line and
`layoutSequence()` (`sequence-layout.js`) draws it from the order of things
alone, so after a canvas edit is written to the code (`sequenceToCode()`), the
editor lays the diagram out again (`redrawDiagram()`) and `mergeDiagram()`
hands sequence diagrams to `mergeSequence()`, which keeps element IDs and
colours by key (`mergeLaidOut()` in `relayout.js`, shared with mind maps). Keys are the participant ID, `from->to#n` for messages,
`note:<participants>#n`, `block#n` (and `block#n/k` for `else`, `and` and
`option` lines), and `life:<participant>` for lifelines. Code the reader
doesn't know is an `UnsupportedEdit`, and the diagram is then drawn one way by
the converter.
Mind maps work the same way (`mindmap.js`, `mindmap-layout.js`):
`parseMindmap()` reads the tree from indentation, `layoutMindmap()` puts the
branches round the central topic, and `mindmapToCode()` reads the tree back
from the drawing (connectors give the parent, position the order of
siblings) and moves each topic's line with the icon, class and comment lines
under it. A topic's key is its Mermaid ID, or its text with `#2`, `#3`… for
repeats; its connector is tagged `edge` with the same key. Parts whose tag
carries `look` (the colours the layout gave them) take the layout's colours
again when they move branch, unless the user recoloured them.
Class, ER and state diagrams (`class.js`, `er.js`, `state.js`) share
`graph.js`: each type's `parse` records which lines define each box and
link, `layoutGraph()` draws a fresh diagram with a small layered layout
(`layered()` in `graph-layout.js`), and `graphToCode()` reads the drawing
back and has `patchGraph()` rewrite only the lines of what changed, renaming
a class or entity everywhere it's mentioned and checking the result reads
back as drawn. Unlike sequence diagrams and mind maps they aren't laid out
again: code edits go through `mergeDiagram()` like flowcharts, which keeps
positions and compares arrows by what their heads mean (`heads.js`). Keys
are the class, entity or state ID (`[*]` and `[*]end` for the start and end
states) and `from->to#n` for links, where `from` is the left side of the
Mermaid statement and its marker is the arrow's start head. Diagram types
the editor draws natively are checked with `mermaid.parse()` instead of being
drawn by the converter first.
`controller.set({ name })` rerenders
the export name without resetting the editor, and
`exportScene(scene, { frameId })` fixes the export bounds to a frame. The
existing `onChange` and R/Shiny contracts are unchanged. `window.scratchy.ctrl`
and `.doc` are getters for the active session, and `.workspace` is the
standalone host.

## 6. Libraries and the licence rule

Bundled code must be MIT-compatible (permissive: MIT, ISC, BSD, Apache-2.0
with its licence text shipped beside the bundle), listed in `inst/COPYRIGHTS` (and in
`Authors@R` as `ctb`/`cph` when it is substantial), and credited in the
README. esbuild writes the bundle's licences to
`excalidraw-widget.js.LEGAL.txt`. Current: Excalidraw 0.18.1, React 19,
Mermaid (through @excalidraw/mermaid-to-excalidraw), MathJax 3 (mathjax-full,
loaded on first use; `build.mjs` copies its licence to `mathjax.LICENSE.txt`),
rough.js,
perfect-freehand, lz-string, DiceBear with Open Peeps (CC0 art), the fonts
in `inst/fonts/LICENSES`, and the excalidraw-libraries stickers.

## 7. Tools and the build cycle

Node 22 or later, R 4.1 or later. Memorise this:

```bash
cd srcjs
npm install
npm test            # unit tests (WITH_R=1 also checks R reads what JS writes)
npm run build       # inst/htmlwidgets/lib/excalidraw-widget, inst/js/peeps.js, inst/stickers/index.json
npm run site        # site-dist/
npm run e2e         # Chromium; BROWSER=webkit for WebKit
npm run e2e:workspace # boards: migration, Undo, recovery, search and scale
npm run e2e:projects  # projects: Markdown sync, drafts, slides, PPTX/PDF, ZIP
```

```r
devtools::document(); devtools::test()   # NOT_CRAN=true also runs the Chrome tests
```

The build stops if `srcjs/package.json` and `DESCRIPTION` give different
versions. It is deterministic: CI rebuilds and fails if the result differs
from what is committed, so always commit the rebuilt files.

## 8. How to update things

- **Bump the version:** `DESCRIPTION` and `srcjs/package.json`, then
  `npm run build` (the version goes into the bundle and `VERSION.json`), and
  `NEWS.md`.
- **Update Excalidraw:** change the pin in `srcjs/package.json`, `npm
  install`, `npm run build`, check `excalidraw_dependency()`'s version in
  `R/widget.R`, run every test (Mermaid and exports go through it too).
- **Update mermaid-to-excalidraw or Mermaid:** `build.mjs` patches the
  converter's subgraph lookup (the `mermaid-subgraph-ids` plugin) and stops
  the build if that code changes. Check whether a new converter release finds
  subgraphs by itself (`npm run e2e` has a swimlanes check), and remove the
  patch if it does.
- **Change a preset or font:** edit `R/presets.R` / `R/constants.R`, then
  `Rscript data-raw/extras-json.R` and `npm run build`.
- **Add a sticker library:** put the `.excalidrawlib` in `inst/stickers`, add a
  row to `manifest.csv`, `npm run build`.
- **Change the website:** edit `site/`, `npm run site`, preview `site-dist/`
  (`.claude/launch.json` has a "site" entry), `npm run e2e`.

## 9. Tests

- `tests/testthat/`: the R package; snapshot tests draw text as outlines so
  they match across systems; Chrome, Quarto, d2 and officer tests skip when
  those are missing.
- `srcjs/test/`: scene helpers, presets and restyle against the R package,
  Obsidian files read from R's output (`fixtures/`, written by
  `srcjs/test/make-fixtures.R`).
- `srcjs/test/search.test.js`: ranked search, typos and filters.
- `srcjs/test-e2e/e2e.mjs`: the website in Chromium and WebKit: drawing,
  reload, stickers, people, presets, Mermaid and two-way diagrams, exports,
  animated SVG, Obsidian files, offline use, page errors.
- `srcjs/test-e2e/workspace/run.mjs` and `projects/run.mjs`: the workspace
  and project suites. They serve `site-dist/`, so run `npm run site` first.

Writing e2e checks that hold up on slow CI runners:

- Wait for state, never for a fixed time: poll with `waitForFunction`, or a
  loop with a deadline inside `page.evaluate`.
- Switch tools with `useTool()` (it waits until the editor shows the new
  tool), and end drags with `release()` (it lets the drawing catch up before
  the mouse goes up). WebKit applies pointer moves a frame late.
- In a search box, Escape first clears the text; clear it before pressing
  Escape to close a dialog, or the dialog stays open and blocks later checks.
- Open a dialog only if it isn't already open from the previous check.

## 10. Continuous integration and publishing

- `R-CMD-check.yaml`: macOS, Windows, Linux (release, oldrel), plus an
  `install_github` smoke test.
- `js.yaml`: unit tests, the committed-bundle check, e2e in Chromium and
  WebKit.
- `pages.yaml`: `site-dist/` with the pkgdown site in `site-dist/r/`, to
  https://jossammil.github.io/scratchy/.
- R-universe (`jossammil.r-universe.dev`) builds binaries, including the
  WebAssembly build that denr installs.

## 11. How changes land

- One short branch per change, a pull request into `main`, merged with a
  merge commit. Delete the branch after the merge.
- Before pushing: `npm test`, `npm run build` (commit the rebuilt `inst/`),
  `npm run site` and the e2e suites the change touches; `devtools::test()`
  for R changes, and `devtools::document()` when roxygen changed.
- Each feature PR adds a section under `# scratchy (development version)` in
  `NEWS.md` and updates `dev/multi-board/` when the workspace changes.
- After a merge, check that `js` and `R-CMD-check` pass on `main` too: a flaky
  check can pass on the PR and fail after the merge.

## 12. Working with denr

denr (the R workspace in the browser, checked out beside this repository
at `../denr`) vendors the editor bundle the way it vendors Plank: its
`scripts/sync-scratchy.mjs`
copies `inst/htmlwidgets/lib/excalidraw-widget/`, `inst/stickers/`,
`inst/COPYRIGHTS` and `LICENSE` and records this repository's commit. Its
Sketch panel loads the bundle with `import()` and calls
`Scratchy.mount()`; in R, `Draw()` and the Plots panel's Sketch button
use the scratchy package itself, installed from R-universe.

**The contract** (change it only together with denr):

- `inst/htmlwidgets/lib/excalidraw-widget/excalidraw-widget.js` is an ES
  module that sets `globalThis.Scratchy` and finds its fonts and chunks
  next to itself.
- `VERSION.json` there: `{ scratchy, excalidraw }`.
- `inst/stickers/index.json` and the `.excalidrawlib` files beside it.
- The controller members and options in section 5, `Scratchy.files` and
  `Scratchy.extras.download`.

When any of these change, run denr's `npm run sync-scratchy`, its unit
tests and its `sketch-*` e2e checks. By hand, in `../denr`: make a branch, run
`npm run sync-scratchy`, `npm test`, `npm run build` and `npm run e2e`, try
the Sketch panel (Ctrl+Alt+D) in its preview (`.claude/launch.json` has a
"denr" entry), then open a pull request in `jossammil/denr-app`. denr's
checks find scratchy's sidebar button by the start of its title
(`scratchy: stickers…`), so adding a sidebar tab doesn't break them.

denr picks up a new bundle by itself: its `update-scratchy` workflow checks
this repository daily, and `.github/workflows/notify-apps.yaml` here asks it
to run as soon as `js` passes on `main` (once an `APPS_DISPATCH_TOKEN`
secret is set). It syncs, runs the Sketch checks in Chromium and WebKit, and
publishes only if they pass.

## 13. Debugging

| Symptom | Likely cause | Fix |
|---|---|---|
| Editor area blank | the element has no height | give it a height; `mount()` only makes a static element `position: relative` |
| Website shows an old build | the service worker's cache | the cache name carries a content hash: reload twice, or unregister it in DevTools |
| `js` CI fails at "bundle matches" | rebuilt files not committed | `npm run build` and commit `inst/` |
| Stickers tab empty in R | `extras = FALSE`, or the stickers dependency did not load | check `excalidraw()`'s dependencies |
| Text boxes too wide/narrow in R | font not registered | `exc_fonts()`; systemfonts must see `inst/fonts` |
| `devtools::test()` deletes `_snaps/render/*.svg` | the render tests skipped (systemfonts too old), so testthat thinks the snapshots are unused | `git checkout -- tests/testthat/_snaps`; update systemfonts |
| A macOS CI job fails with "job was not acquired" | no runner was free | re-run the job; don't change code |
| An e2e check passes locally but fails on CI | a fixed wait or an unsettled drag | see section 9 |

Handles: `el.scratchy` (the controller) on any mounted element;
`window.scratchy` (`{ ctrl, doc, workspace, version }`) on the website.

## 14. Glossary

- **scene**: Excalidraw's JSON (`elements`, `appState`, `files`); `exc_scene` in R.
- **controller**: what `mount()` returns.
- **extras**: the scratchy sidebar.
- **chart id**: `customData.scratchy.chart`, marking elements generated from one plot.
- **denr**: the browser R workspace that embeds the editor as its Sketch panel.
