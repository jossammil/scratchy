# Roadmap after the workspace release

Implemented in 0.2.0: the persistent vault explorer (Outline and reorderable Slides filmstrip), nested project canvases, split-view master Markdown (with Mermaid blocks, pipe tables, callouts, Clean view and Quarto `.qmd` export), flicker-free slideshow, layer-batched PowerPoint export, rendered PDF, portable project ZIP, standalone-to-deck assembly, searchable stickers, Command Palette (`Cmd/Ctrl+K`), side-by-side split editing, automatic local folder mirroring, and R `read_scratchy_project()` integration. See [Projects and slides](projects-and-slides.md).

## Next phase (0.3.0)

Each item ships on its own short branch and pull request into `main`. Changes to the shared editor (`srcjs/src/core/`) add optional mount options only, so denr's Sketch panel keeps working; each is checked in denr with `npm run sync-scratchy`.

| Order | Feature | User workflow and completion criteria |
|---|---|---|
| 1a | Equations | `$$…$$` and inline `$…$` in Markdown, and an Equation sidebar tab on any board, render TeX as MathJax SVG images that survive PowerPoint, PDF and R exports. The TeX stays editable. |
| 1b | R and Quarto code chunks | ```` ```{r} ```` fences run only when the user presses Run, in webR in the browser or in the user's own R session (`scratchy_workspace()`). Output (text, plots, tables) lands under the chunk and is marked stale when the code changes. Plain Markdown round trips are unchanged; Quarto export keeps the chunks live. |
| 2 | Linked detail boards | Link a shape to another board (or create a detail board from it), follow the link, and return through clickable breadcrumbs or Alt+←. Links use board IDs, so they survive renames, and are remapped through backup/restore, duplication and project ZIPs. |
| 3 | Two-way Mermaid and faster diagrams | Mermaid code and native Excalidraw shapes stay in step both ways: edit the code, or drag, add, connect and rename on the canvas, in boards and in slide layouts. In order: flowcharts, connected steps with a drag-and-drop shape palette, process/table/org templates, sequence diagrams, mind maps and org charts, then class, ER and state diagrams. Edits the syntax cannot express keep the diagram code-owned and say why. R's `exc_mermaid()` tags its output the same way, so diagrams made in R can be edited both ways. |
| 3b | D2 in the browser (spike) | Decided: not now. The wasm build is large (19 MB unpacked), MPL-2.0 and mostly repeats what two-way Mermaid now does; `exc_d2()` stays as it is. See [D2 in the browser](d2-spike.md). |
| 4 | Richer retrieval | One search module for the palette, All boards, the explorer and stickers: exact, prefix and substring matches rank above typo matches; filters `in:`, `folder:`, `label:`, `type:`, `pinned`, `updated:`; board text is searchable. |
| 5 | Collaboration and external sharing (research) | A written comparison of static, serverless options (fragment share links, read-only HTML viewer, shared-folder sync on the mirror, peer-to-peer, handoff to presentation apps) with a recommendation for the next phase. Written: it recommends share links for one board next, then a read-only HTML export. See [Collaboration and sharing](collaboration.md). |
