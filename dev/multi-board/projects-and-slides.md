# Projects, master Markdown and slides

How the website's project explorer, master Markdown and slides work, and the storage rules behind them. The explorer and the All boards collection share the same saved canvases; open tabs remain independent editing sessions. This is a feature of the standalone website: R, Sketch Studio and denr keep their existing interfaces.

## Using projects

The left explorer lists projects and their nested canvases. Use **＋ Project**, then **＋ Canvas**, or import an ordinary `.md` file. A parent section has its own overview canvas as well as its children. The explorer's action buttons offer rename, child canvas, duplicate, move, slide inclusion, title visibility, reflow and trash. Drag a section onto another to nest it, or use **Move section…** to choose its parent and sibling order. Moves reject cycles and more than six heading levels.

Toggle the explorer with the top-left button or Cmd/Ctrl+\\. Resize its right edge with a pointer, or focus the separator and use the arrow keys. Width, collapsed state and expanded sections persist. The explorer becomes a drawer on narrow screens. **All boards** and Cmd/Ctrl+P retain the gallery, label search, pins and legacy folders. Search in All boards, the palette, the explorer and the sticker sidebar ranks exact titles, then prefixes, then words in the title, then words in the drawing's text, then typo matches. All boards and the palette also take filters, shown as removable chips: `in:<project>`, `folder:<name>`, `label:<text>`, `type:board|canvas|project|command`, `pinned` and `updated:<7d` (or `>30d`, `today`); quote values with spaces.

Existing drawings migrate into **My sketches** without changing their scenes. **Link to Markdown** explicitly converts that collection: text becomes linked annotations in place, existing folders become parent overview canvases, and existing titles are hidden on the original canvases. Hand drawings, image files, positions and text styles remain intact. Conversion is recorded in project history.

## One source document per project

**Source** opens a master Markdown tab. Every heading is a canvas; heading depth establishes its parent. Body paragraphs, simple lists, code and images become elements on that heading's canvas. Code is displayed and never runs, except R chunks when you press Run (below). A block containing a single web link gets a native canvas link. Multiple inline links remain in the source, with plain display text on the canvas. Unsupported blocks remain in the source and display as text.

R chunks: a Quarto-style ```` ```{r} ```` fence (options such as ```` ```{r fig, echo=FALSE} ```` are kept) is a runnable chunk; a plain ```` ```r ```` fence is inert code, so ordinary Markdown round-trips unchanged. Chunks run only when the user presses **▶ Run R** (or uses the palette), top to bottom, sharing one R environment as in Quarto. They run in webR in the browser, or in the user's R session after `scratchy_connect()`. Output is drawn under each chunk as elements tagged `role: "output"` with the hash of the code that made them. Running a chunk moves later content down by the change in output height. Output is saved with the canvas and never written to the Markdown. After a source edit it is kept, greyed out (stale) when its chunk's code changed, and removed with its chunk. Reflow places it under its chunk. The local connection serves only 127.0.0.1, answers only the site's origin and `localhost` pages, and needs the token, which is kept in this tab's session storage and removed from the address bar.

Equations: a `$$...$$` block, or a paragraph containing inline `$...$` math, becomes an equation image typeset with MathJax (SVG drawn as paths, so exports match). Inline math follows Pandoc's rule (no space just inside the dollars, and no digit right after the closing one), so "$5 and $10" stays text. A paragraph mixing prose and math is typeset as one image, wrapped at about 70 characters per line. Equations are owned by the source: move or resize them freely, but edit the TeX in Source. They are typeset again only when their TeX changes. Inline math in lists, callouts and headings stays as `$...$` text.

```md
---
title: Research project
---
# Overview

Describe the project.

## Methods

- Collect data
- Review results

# Findings

![Results](assets/results.png)
```

Scratchy adds hidden `<!-- scratchy:node ID -->` and `<!-- scratchy:block ID -->` comments. Keep these comments with their headings and blocks when rearranging the source. Their identities preserve the matching canvases, drawings and text positions through renames and moves. Duplicate sections through the explorer, or remove copied ID comments; duplicate IDs are rejected. Removing an ID intentionally creates a new identity.

Inline images adjacent to text are separated into their own linked image blocks when applied.

Source edits remain a browser-saved draft until **Apply to canvases**. The preview reports new and removed canvases and unsupported content. Invalid YAML and duplicate IDs retain the draft without changing the saved project. **Discard draft** restores the current source. Text before the first heading becomes an Overview canvas when applied.

Canvas text changes flow back into the master after editing finishes, including new annotations and shape labels. Deleting body text removes its block; Undo restores it under the same identity. Deleting a title hides the title while retaining the canvas. Source edits retain drawing elements, positions, fonts and colors. **Reflow Markdown text** explicitly resets generated text positions; hand drawings and annotations remain in place.

Mermaid flowchart, sequence, mind map, class, ER and state blocks are edited both ways. Moving, relabelling, reshaping, connecting or deleting their shapes on the canvas rewrites the block's code in place; editing the block redraws it while keeping shapes where they were moved. Elements carry `customData.scratchy.diagram { diagramId, key, role, source, rev }`, where `key` is the Mermaid node ID or `from->to#n` for an arrow and `diagramId` is `md_<node id>_<block id>`. Canvas edits the code can't express (see `UnsupportedEdit` in `srcjs/src/core/diagram/flowchart.js`) leave the code unchanged and mark the diagram with an error. A sequence block is drawn with native shapes: dragging a participant sideways or a message, note or block frame up or down moves its line in the code, and the diagram is laid out again in the new order. A mind map block works the same way: connecting a topic to a new parent, dragging it past its siblings or deleting it rewrites the indented code. Class, ER and state blocks are drawn with native shapes and keep their places like flowcharts: editing a box's text renames it or changes its members, attributes or description, and an arrow's heads and line style give the relationship. Other diagram types stay code-owned. Steps added from the shape palette, the **+** buttons or Excalidraw's Cmd/Ctrl+arrow join the block's diagram and are kept when the source is applied again. The source editor's **Template…** menu inserts a template as a Mermaid block (or a table); a `%% scratchy-layout: cycle`, `lanes` or `tree` line in a block lays it out as a circle, as lanes or as an org chart on the canvas.

**Add image…** embeds an image under a relative `assets/` path and applies the source and image together. Referenced images must be bundled with the project; Scratchy does not silently fetch remote resources. Missing images show a placeholder and block slide exports.

## Presentations

New canvases have a 1280 × 720 slide frame, and the first time one is opened it is zoomed to fit (never past 100%). Slides follow heading order, depth first. Exclude a canvas through its actions, or present just one section and its descendants. The explorer's **Slides** view shows the deck as thumbnails; drag one to reorder the slides, which moves the section in the master. **Present** (or the command palette's **Present from current slide**) opens a read-only browser slideshow with arrow keys, Page Up/Down, Home/End, click or swipe, `F` for fullscreen, `B` for a blank screen and Escape. Selecting boards (or a folder) in **All boards** and choosing **Create slide deck** makes a new project from copies of them, leaving the originals in place.

**Export…** offers:

- **PowerPoint**: editable text boxes with their canvas positions, colors, sizes and fonts; drawings and images are embedded as transparent raster layers in stacking order. The target computer needs the named fonts for matching metrics. Choose Arial for more portable editable text. PowerPoint is an editable approximation; it does not preserve every Excalidraw text/font detail.
- **PDF**: rendered slide frames at double resolution, retaining the browser's canvas appearance. Pages use each frame's size.
- **Portable project ZIP**: `project.md`, readable nested `canvases/` files, relative images and a recovery manifest. It includes the current project and excludes historical versions and trash. R reads it with `read_scratchy_project()`.
- **Quarto**: a ZIP with `slides.qmd` in the `excalidraw-revealjs` format, one SVG per slide and the editable `.excalidraw` canvases.

Drafts must be applied or discarded before presenting/exporting. Each deck uses one frozen snapshot. Content outside a slide frame is identified for review and clipped at the frame boundary. Full workspace ZIP remains the recovery format for project history, board history, trash, drafts, libraries and tabs. Both ZIP types restore from **All boards → Restore ZIP…**. Old version-one backups still import. Restoring preserves existing projects; conflicts become separate projects with independent canvas IDs, and repeat imports skip identical copies. Ordinary files can also be opened directly; importing `.md` creates a new project. The manifest is the authoritative recovery source, so externally edited exported files should be imported individually rather than edited inside a recovery ZIP.

## Linked boards

A shape can link to another board with `scratchy://board/<board id>`, optionally with `?element=<element id>` to open the board at that shape. Board IDs never change on rename or move. With one shape selected, the project bar offers **Link to board…** (choose a board in the palette) and **＋ Detail board**, which creates a board named after the shape's text, links the shape to it and records a `parentLink { boardId, elementId }` on the new board. In a Markdown project the detail board is a new canvas nested under the current heading, so it also appears in the source and outline. Links can also be pasted with Excalidraw's own link editor (Ctrl+K on a selected shape); the palette copies a link to the current board or selected shape.

The breadcrumb in the project bar uses, in order: the trail of links followed to reach this board, the chain of `parentLink`s, and the project's heading path. Crumbs open their board; **← Back** and Alt+← walk the trail back. `#board=<id>&element=<id>` in the page address opens that board once and is then removed from the address. Link code lives in `srcjs/src/workspace/links.js` (format and remapping) and `navigator.js` (navigation and UI).

Whenever boards get new IDs (restoring a ZIP over changed boards, duplicating a project or section, or the recovered copy made after a conflict), board links and `parentLink`s among those boards are rewritten in the current scenes, history and project versions. A restored board keeps the archive's fingerprint, so restoring the same archive again still recognises it. Links to boards outside an exported project ZIP stay as they are and show **Linked board not found** until relinked. Exports keep the links in `.excalidraw` files; PowerPoint and PDF keep only web links.

## Boards, history and backups

Boards have stable IDs, independently versioned content, file references and viewport state. Folders and the workspace layout are separate records. Images are stored once, keyed by SHA-256, so history does not repeat them; Excalidraw's file IDs and metadata are kept when scenes are reassembled, and garbage collection removes images nothing refers to any more.

Saves are per editor session and debounced 300 ms. Switching, closing and backing up capture the editor directly and wait for its save. Only the visible editor receives keyboard commands; inactive open editors keep their Undo, and closed ones are released. Reloading restores tabs lazily with new Undo sessions. External file handles live only in memory and never follow duplicates or restored boards.

Board history keeps the latest 50 versions: a checkpoint every five minutes of changed work, plus one before clearing, restoring or trashing. Viewport and selection changes never make history. Trash expires after 30 days, cleaned up at startup.

Workspace ZIPs use the `scratchy-workspace` format (versions 1 and 2 restore). Current drawings are ordinary `.excalidraw` files; `manifest.json` and `assets/` carry organization, history, trash, libraries and layout. The whole archive is validated (records, relationships, fingerprints, images) before one import transaction. Existing work is kept: identical imports are skipped and conflicting versions get separate IDs. File permissions and Undo stacks are not included.

## Storage and conflicts

IndexedDB version 4 holds boards, folders, revisions, assets, workspace state, projects, documents and whole-project versions, with indexes for boards by project, revisions by board and project versions by project. Upgrading from the single-drawing site (version 1) copies its scene, name and theme into a board in one transaction, together with a marker, so a retry cannot duplicate it; the original `kv` values stay as they were. A blocked upgrade asks other windows to close, and failed saves offer retry and a download of the drawing.

Project changes run through one queue per project. A change to the master (Apply, outline edits, or canvas text flowing back) commits the master, hierarchy, scenes and images in one transaction. A drawing change that leaves the master untouched writes only that canvas. Project history keeps 50 whole-project versions: one before every outline, source, trash or restore change, and otherwise at most one every five minutes of drawing. Revision checks protect both the project and its canvases. Concurrent stale edits recover a whole project rather than splitting a linked canvas from its source, and an unchanged stale editor refreshes from the current project.

If canvases change after a draft begins, the source editor shows the current source beside the draft. Choose **Keep current source** or **Apply this draft**; earlier source and drawings remain in project history. Removing a section preserves the prior project version and trashes its canvases. Whole-project trash expires after 30 days. Source IDs and images survive portable and full backups; file handles and session Undo stacks do not.

Project and presentation code lives in `srcjs/src/workspace/projects/` and `presentations/`. Export libraries load on demand and are cached for offline use in the service worker's background pass. The shared editor only adds the optional `frameId` export argument. The site build includes a generated `workspace/THIRD-PARTY-NOTICES.txt` for bundled dependencies.

## Checks

From `srcjs/`:

```sh
npm ci
WITH_R=1 npm test
npm run build
npm run site
npm run e2e
npm run e2e:workspace
npm run e2e:projects
```

Repeat the three browser suites with `BROWSER=webkit`, and run `Rscript -e 'devtools::test()'` from the repository root. CI runs all of them.

## Limits

Browser storage is not an off-device backup, and a browser does not confirm that a downloaded ZIP was kept. Closing a tab abruptly within the 300 ms save delay can lose that last change. Open editors use memory; close unused tabs. Undo is per visit. PowerPoint text is an editable approximation whose metrics depend on the fonts installed on the computer that opens it (choose Arial for portability); PDF uses rendered pages. Folder mirroring needs Chrome or Edge and pauses after a restart until permission is granted again; ZIP backup works everywhere. Running chunks in webR needs a connection the first time it loads; the local R connection was tested in Chrome.
