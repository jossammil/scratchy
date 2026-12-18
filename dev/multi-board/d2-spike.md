# D2 in the browser: decision

**Decision (2026-12-17): not now.** scratchy keeps D2 as it is: R's `exc_d2()` runs the `d2` command-line tool and places the result as an SVG image. The web editor, projects and denr get no D2 support in 0.3.0. This was roadmap item 3b. No D2 code was downloaded or bundled.

## What exists today

- `exc_d2()` (`R/d2.R`) needs the `d2` CLI on the computer. It draws D2's sketch-mode SVG with the chosen handwriting font and returns a scene holding one image. The boxes and arrows can't be edited one by one.
- It can't run in webR, so denr's Sketch panel has no D2.
- The web editor and project Markdown have no D2 blocks.

## The browser package

Checked from npm metadata only, without downloading the package.

| | |
|---|---|
| Package | `@d2lang/d2` 0.4.0 (formerly `@terrastruct/d2` 0.3.0) |
| Licence | MPL-2.0 |
| Size | 19.1 MB unpacked, 15 files, no dependencies. Probably around 5 MB compressed over the network (not measured). The whole editor bundle is about 11 MB. |
| Runtime | WebAssembly in a web worker. A strict CSP needs `workerURL` pointing at a served worker file. |
| API | `compile()` (returns the laid-out diagram plus render options), `render()`, `renderSVG()`, `validate()`, `format()` |
| Layouts | dagre and ELK; TALA is a separate commercial engine. Sketch mode is built in. |

## What it could give, from least to most work

1. **D2 as a picture, anywhere.** A D2 tab beside the Mermaid tab, and D2 blocks in project Markdown, drawn with `renderSVG()` as the same flat image `exc_d2()` makes. Nothing to install, and it would work offline and in denr. This is the one gain Mermaid can't cover.
2. **D2 as editable shapes, one way.** Map `compile()`'s laid-out shapes and connections to native Excalidraw elements. Canvas edits would not go back into the D2 code, like Mermaid diagrams before 0.3.0.
3. **D2 kept in step both ways,** like the Mermaid types in `src/core/diagram/`. That needs a D2 reader and a minimal-patch writer of our own: about as much work as all the two-way Mermaid work.

## Why not now

- **Mermaid already covers most of it.** Flowcharts, connected steps, templates, sequence, mind map, org chart, class, ER and state diagrams now stay in step both ways. D2's extras (nested containers, grid layouts, `sql_table`, better automatic layout, a nicer sketch style) matter mainly to people who already write D2.
- **Weight.** Option 1 would add about half again to the first-use download, and every offline install would have to cache it, for a feature few people would use.
- **Licence.** Bundling MPL-2.0 code needs a deliberate exception to the MIT-compatible rule in `DEVELOPER-GUIDE.md` §6. MPL-2.0 is file-level copyleft and could be shipped unmodified with its licence text, but it would be the first exception.
- **Setup.** The worker file has to be served by the site, the R widget and denr, each with its own paths and CSP.

## What would change the answer

- Users asking for D2 in denr or the web editor, where `exc_d2()` can't help.
- A browser build that is much smaller, or one that can be fetched on demand from a CDN with an acceptable offline story.
- A decision to allow MPL-2.0 libraries in lazy, optional chunks.

If the answer changes, start with option 1 as an optional lazy chunk loaded the way Mermaid and MathJax are, measure the real download and cache size, and check the worker in denr. Keep `exc_d2()` as it is.
