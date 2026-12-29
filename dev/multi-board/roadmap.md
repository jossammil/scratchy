# Roadmap after the workspace release

Implemented in 0.3.0: Mermaid diagrams that stay in step with their code both ways (flowcharts, sequence diagrams, mind maps, class, ER and state diagrams) with templates and a shape palette, equations, R and Quarto code chunks, linked boards with breadcrumbs, ranked search with filters, and a browser reset. Each is described in the table below and in `NEWS.md`.

Implemented in 0.2.0: the persistent vault explorer (Outline and reorderable Slides filmstrip), nested project canvases, split-view master Markdown (with Mermaid blocks, pipe tables, callouts, Clean view and Quarto `.qmd` export), flicker-free slideshow, layer-batched PowerPoint export, rendered PDF, portable project ZIP, standalone-to-deck assembly, searchable stickers, Command Palette (`Cmd/Ctrl+K`), side-by-side split editing, automatic local folder mirroring, and R `read_scratchy_project()` integration. See [Projects and slides](projects-and-slides.md).

## The 0.3.0 phase

Every item below was merged into `main` before the release (pull requests #6
to #23 in scratchy, and [denr-app#8](https://github.com/jossammil/denr-app/pull/8)
for the denr sync).

Each item shipped on its own short branch and pull request into `main`. Changes to the shared editor (`srcjs/src/core/`) add optional mount options only, so denr's Sketch panel keeps working; each is checked in denr with `npm run sync-scratchy`.

| Order | Feature | User workflow and completion criteria |
|---|---|---|
| 1a | Equations | `$$…$$` and inline `$…$` in Markdown, and an Equation sidebar tab on any board, render TeX as MathJax SVG images that survive PowerPoint, PDF and R exports. The TeX stays editable. |
| 1b | R and Quarto code chunks | ```` ```{r} ```` fences run only when the user presses Run, in webR in the browser or in the user's own R session (`scratchy_connect()`). Output (text and plots) lands under the chunk and is marked stale when the code changes; data frames print as text for now. Plain Markdown round trips are unchanged; Quarto export keeps the chunks live. |
| 2 | Linked detail boards | Link a shape to another board (or create a detail board from it), follow the link, and return through clickable breadcrumbs or Alt+←. Links use board IDs, so they survive renames, and are remapped through backup/restore, duplication and project ZIPs. |
| 3 | Two-way Mermaid and faster diagrams | Mermaid code and native Excalidraw shapes stay in step both ways: edit the code, or drag, add, connect and rename on the canvas, in boards and in slide layouts. In order: flowcharts, connected steps with a drag-and-drop shape palette, process/table/org templates, sequence diagrams, mind maps and org charts, then class, ER and state diagrams. Edits the syntax cannot express keep the diagram code-owned and say why. R's `exc_mermaid()` tags its output the same way, so diagrams made in R can be edited both ways. |
| 3b | D2 in the browser (spike) | Decided: not now. The wasm build is large (19 MB unpacked), MPL-2.0 and mostly repeats what two-way Mermaid now does; `exc_d2()` stays as it is. See [D2 in the browser](d2-spike.md). |
| 4 | Richer retrieval | One search module for the palette, All boards, the explorer and stickers: exact, prefix and substring matches rank above typo matches; filters `in:`, `folder:`, `label:`, `type:`, `pinned`, `updated:`; board text is searchable. |
| 5 | Collaboration and external sharing (research) | A written comparison of static, serverless options (fragment share links, read-only HTML viewer, shared-folder sync on the mirror, peer-to-peer, handoff to presentation apps) with a recommendation for the next phase. Written: it recommends share links for one board next, then a read-only HTML export. See [Collaboration and sharing](collaboration.md). |

## Releasing a version

1. Set the version in `DESCRIPTION` and `srcjs/package.json`, then
   `npm run build` and `npm run site`, and commit the rebuilt files.
2. Rename `# scratchy (development version)` in `NEWS.md` to the version, and
   group its sections under browser and R headings, as 0.3.0 does.
3. Run `devtools::document()`, `devtools::test()` with `NOT_CRAN=true`, and
   `R CMD check`; run every e2e suite in Chromium and WebKit.
4. Update the opening paragraph of this page.
5. After the merge: check R-universe builds the binaries (denr installs the
   WebAssembly one), then let denr's `update-scratchy` workflow pick up the
   new editor, or sync by hand (DEVELOPER-GUIDE.md, section 12).

## Open follow-ups

Small, known gaps from the 0.3.0 work, in no particular order:

- **Data frames as tables.** R chunk output prints data frames as text; the
  plan was a native table (reusing the Markdown table layout).
- **Render with Quarto.** With `scratchy_connect()` and the Quarto CLI, offer
  to render the exported deck in the user's R session.
- **Safari and the local R connection.** The connection to
  `scratchy_connect()` has not been tested in Safari, which is stricter about
  an https page talking to `http://127.0.0.1`.
- **Equations.** Check that a real double-click on an equation reopens its
  TeX in the Equation tab (the tests drive it through the controller).
- **Flowchart shapes.** Data, database and subroutine steps are drawn as
  plain rectangles; give them their own drawings.
- **A rare WebKit flake** in the board-links e2e check: seen occasionally on
  CI, not reproduced locally. Fix it when it next shows up.
- **Declare `mermaid` in `srcjs/package.json`.** It is imported directly but
  only installed as a dependency of `@excalidraw/mermaid-to-excalidraw`.
- **R's `exc_stickers(query =)`** still uses substring matching; it could
  share the website's ranked search.

Found in the website UI review of 2026-12-20 and left for later:

- **Edits during a project canvas save.** When saving a linked canvas
  rewrites its scene (diagram code, tags), the rewrite replaces the editor's
  elements, so an edit made while that save was running is overwritten.
  Ordinary boards no longer lose such edits. Skipping the rewrite risks
  duplicate Markdown blocks, so this needs a merge of the two scenes.
- **Narrowing a desktop window** to phone width doesn't switch Excalidraw to
  its phone layout until something else re-renders the editor (its
  breakpoint is refreshed after the resize's last render). Phones, which
  start narrow, are fine.
- **320 px screens.** Excalidraw's toolbar is about 7 px too wide, so the
  More tools button is slightly clipped. 360 px and wider fit.
- **Thumbnails in private Safari windows.** IndexedDB can't store Blobs
  there, so thumbnails are never saved and the filmstrip and All boards show
  none. Keeping them in memory only is not enough: Link to Markdown writes
  the in-memory board records back, Blob and all, and would fail.
- **Saved views from before the fix.** Slides first opened before 0.3.0 kept
  the 100% view they were saved with; only never-opened ones are fitted.

## Candidates for the next phase

From [Collaboration and sharing](collaboration.md): share links for one
board, then **Export → HTML**, then a page on handing decks to Google Slides,
Keynote, Obsidian and Quarto Pub. In-browser D2 stays out unless something in
[D2 in the browser](d2-spike.md) changes.
