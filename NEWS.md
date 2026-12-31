# scratchy (development version)

* **Send to story…** (in the website's *Board…* menu and the command palette) adds the drawing on show to a story in [RUMB](https://jossammil.github.io/rumb/) or [Story Studio](https://jossammil.github.io/story-studio/), open in another tab of the same browser. The picture is Excalidraw's own SVG, so equations, images and handwriting arrive as drawn. Nothing goes through a server.
* The website's R chunks use the copy of R that denr publishes beside it, when it is the same version, so the two apps share one download and R chunks run offline once denr has been used. Otherwise R comes from webr.r-wasm.org as before.
* The website's command palette opens the **Mermaid**, **Equation** and **Export** tabs.
* `<br/>` in a Mermaid flowchart's box, group and arrow labels is a line break. It was shown as text.
* The website follows the browser's light or dark setting until you choose one. It used to keep whichever it found on the first visit as if you had chosen it. A setting already saved stays as it is.
* When the RUMB or Story Studio tab is already paired, **Send to story…** says with which app. A tab that was closed without disconnecting gives up its place within about 10 seconds.

# scratchy 0.3.0

## Browser editor & workspace

### Two-way Mermaid flowcharts

* Flowcharts added from the **Mermaid** sidebar tab stay linked to their code. Select one and the tab shows its code: typing redraws the diagram after a short pause, and shapes you moved or restyled stay where they are. New steps are placed next to their neighbours.
* Editing the drawing writes back to the code: rename a shape, change its kind (rectangle, diamond, ellipse), restyle an arrow (dashed, thick, arrowheads), delete shapes or arrows, or draw a new shape and connect it with an arrow. The change is made in place, so comments, `classDef`, `style` lines and the rest of the code are left as written.
* When a canvas change can't be written into the code (for example removing a link from a diagram that uses `linkStyle`, or lines that place several nodes at once with `&`), the tab says why and the code is left alone.
* In Markdown projects, ` ```mermaid ` flowchart blocks work the same way: canvas edits change the block in `project.md`, and editing the block keeps the layout you arranged.
* Other diagram types were drawn one way at first: a code edit redraws them whole. Sequence, mind map, class, ER and state diagrams are now two-way as well; see the sections below.

### Flowchart steps

* The **Mermaid** sidebar tab has a palette of flowchart shapes: process, decision, start/end, data, database, subroutine and connector. Click one to add it after the selected step, or to start a new flowchart; drag one onto a step to connect it after that step, or onto empty canvas to add it to the flowchart.
* A selected flowchart step shows **+** buttons on its four sides; each adds a connected step that way. Excalidraw's own Cmd/Ctrl+arrow shortcut works too. New steps are placed clear of the shapes already there, and their code follows at once.
* Arrows between the same two steps (a loop back, or a second link) now bow apart instead of overlapping, and switching a box between sharp and rounded edges changes its Mermaid shape.

### Diagram templates

* A new **Templates** sidebar tab adds ready-made diagrams: a linear process, a cycle, swimlanes, a decision tree, a timeline, an org chart and a table. All but the table are Mermaid flowcharts, so they can be edited on the canvas or as code in the **Mermaid** tab.
* A cycle keeps its steps on a circle and swimlanes keep each step in its lane, also when steps are added or removed in the code. Any flowchart can ask for these layouts with a comment line, `%% scratchy-layout: cycle` or `%% scratchy-layout: lanes`, which Mermaid ignores.
* **Save selection** keeps the selected shapes as your own template, stored in the library (and, in the workspace, shared by every board). Adding one makes a fresh copy; a flowchart in it becomes a new diagram with its own code.
* In Markdown projects, the **Template…** menu in the source editor's insert bar adds a template as a ` ```mermaid ` block or a table.
* Flowcharts with subgraphs are drawn as shapes again. Newer Mermaid releases renamed the SVG elements that Excalidraw's converter looks for, so every flowchart with a `subgraph` had come out as a flat image.

### Two-way sequence diagrams

* Mermaid sequence diagrams are now drawn with native shapes, not loose lines: a box and a dashed lifeline for each participant (an ellipse for an `actor`), an arrow for each message, notes, frames for `loop`, `alt`, `opt`, `par`, `critical`, `break` and `rect` blocks, activation bars, `autonumber` badges, `box` groups and the title.
* They stay linked to their code both ways. Drag a participant sideways to reorder the participants, or drag a message, note or block frame up or down to move it; resize a frame to take in the messages around it. The code follows, and the diagram lays itself out again in the new order.
* Rename a participant, edit a message or note, restyle an arrow (dashed for a reply, arrowheads for the kind of message), drag an arrow's end onto another lifeline, draw a new arrow between two lifelines to add a message, or delete a message, note, participant or block frame (its messages stay). The code changes line by line, so comments and activation lines move with their message.
* A block emptied on the canvas (its last message dragged out) is left out of the code, because Mermaid can't draw an empty block. A deactivation that no longer follows its activation is dropped for the same reason.
* Code the editor can't read yet (`create` and `destroy`, `links`, the `@{ … }` participant syntax, several statements on one line) is drawn one way, as before. Participants in a `box` group are reordered in the code, not on the canvas.
* In Markdown projects, ` ```mermaid ` sequence blocks on slides work the same way.

### Two-way mind maps and org charts

* Mermaid mind maps are now drawn with native shapes instead of an image: the central topic in the middle, its branches round it clockwise in the order of the code (the first half on the right, the rest on the left), each branch in its own colour. Topic shapes follow the code: `[square]`, `(rounded)`, `((circle))`, `)cloud(`, `))bang((` and `{{hexagon}}`.
* They stay linked to their code both ways. Drag a topic past its siblings to reorder it, connect a topic to a new parent (draw an arrow to it, or drag the end of its connector) to move it there with its subtopics, edit a topic's text, or delete a topic (its subtopics move up a level). The code is reindented to match, and icon, class and comment lines move with their topic.
* Add subtopics with the **+** buttons on a selected topic, the shape palette, or by drawing a shape and connecting it to a topic. Topics that change branch take the new branch's colour, unless you recoloured them.
* Code the editor can't read yet (Markdown strings over several lines, and the `(-` `-)` shapes) is drawn one way, as before. A topic with no border can't hold brackets or line breaks, so such an edit is refused with a message.
* The **Templates** tab has a mind map, and the org chart template is laid out as a tree (`%% scratchy-layout: tree`). In a tree, a link drawn to someone replaces their old one, and the chart is laid out again when people are added, removed or moved.
* In Markdown projects, ` ```mermaid ` mind map blocks on slides work the same way.

### Two-way class, ER and state diagrams

* Mermaid class diagrams, entity relationship diagrams and state diagrams are now drawn with native shapes, laid out in ranks along the flow so links cross as little as possible. A class is a box with its name (and any `<<annotation>>` above it) and then its members, one per line; an entity shows its name and attributes the same way. A state is a rounded box showing its description; `[*]` is a filled dot where the diagram starts and a ringed one where it ends, a `<<choice>>` is a small diamond and a `<<fork>>` or `<<join>>` a black bar.
* Arrowheads say what a relationship is: a hollow triangle for inheritance (dashed for realization), a filled diamond for composition, a hollow diamond for aggregation, an arrowhead for an association (dashed for a dependency), and crow's feet for ER cardinalities, with a dashed line for a non-identifying relationship. Class cardinalities appear in the arrow's label around its text.
* They stay linked to their code both ways, like flowcharts: boxes stay where you drag them. Edit a box's text to rename a class or entity (it is renamed everywhere in the code) or to change its members, attributes or description; change an arrow's ends or line style to change the relationship; relabel an arrow; delete boxes or arrows; or add classes, entities and states with the **+** buttons, the shape palette or a shape connected by an arrow. Editing the code redraws the diagram, keeping what you moved.
* The **Templates** tab has a class diagram, a data model and a state machine.
* Code the editor can't read yet (notes, namespaces, composite states and concurrency, the word forms of ER cardinalities) is drawn one way, as before.
* In Markdown projects, ` ```mermaid ` class, ER and state blocks on slides work the same way.
* Diagrams the editor draws itself (sequence, mind map, class, ER and state) are now checked with Mermaid's parser rather than drawn by Mermaid first, which makes code edits quicker and stops the converter's "not found" errors in the browser console.

### Equations

* Markdown projects render `$$...$$` display math and paragraphs with inline `$...$` math as equation images, typeset with MathJax. Inline math follows Pandoc's rule, so prices such as "$5 and $10" stay text. In lists, callouts and headings, inline math stays as written.
* The editor sidebar has an **Equation** tab with a live preview. It adds an equation to any drawing, and selecting an equation loads its TeX for editing in place.
* Equations are SVG drawn with paths rather than fonts, so they look the same on the canvas and in PowerPoint, PDF, SVG and R exports.

### R and Quarto code chunks

* In Markdown projects, Quarto-style ```` ```{r} ```` chunks are runnable; plain ```` ```r ```` code stays as it was. Chunks never run on their own: use **▶ Run R** in the project bar, or **Run R chunks on this canvas** in the command palette.
* By default chunks run in R in the browser (webR 0.6.1, downloaded from webr.r-wasm.org on the first run). `scratchy_connect()` runs them in your own R session instead, through a token-protected server on 127.0.0.1. Paste its address into **Connect to R on this computer…**, or open the link it prints.
* Printed output, messages and errors appear under each chunk, with errors in red. Plots appear as images. Everything later on the canvas moves down to make room, and the output is saved with the canvas, not the Markdown. Editing a chunk's code greys its output out until it runs again.
* Quarto export puts each canvas's chunks on a slide after it, as live chunks that `quarto render` runs.

### Linked boards

* Select a shape and choose **Link to board…** in the project bar (or the command palette) to link it to another board. Clicking the shape's link icon opens that board, scrolled to the linked shape if the link names one. Links use board IDs (`scratchy://board/<id>`), so renaming or moving a board doesn't break them.
* **＋ Detail board** makes a new board named after the selected shape and links the shape to it. In a Markdown project the new board is a canvas under the current heading; elsewhere it goes in the same folder.
* The project bar shows a clickable breadcrumb trail: the boards you followed links through, or a detail board's parents, or a canvas's headings. **← Back** and Alt+← return along followed links.
* A link to a board that is in Trash or not in the workspace offers to restore it, link to another board, or remove the link.
* Restoring a backup, duplicating a project or canvas section, and recovering a project after a conflict all give boards new IDs; links among the copied boards now follow them. Board links written in Markdown (`[Details](scratchy://board/<id>)`) apply to the text, and links added on the canvas to generated text are kept when the source is applied again.
* `#board=<id>` in the page address opens that board, for bookmarks within one browser.

### Better search

* Search in **All boards**, the command palette, the project explorer, the slide filmstrip and the sticker sidebar now shares one set of rules. Results are ranked: an exact title first, then titles that start with what you typed (or whose words do), then titles containing every word, then boards whose drawings contain them, then typo matches. Typos are forgiven for words of four letters or more (one slip, or two for words of eight or more), including swapped letters and half-typed words, so `anlysis` finds "Analysis" and `staar` finds the star stickers.
* **All boards** and the palette take filters, shown as chips you can remove: `in:<project>`, `folder:<name>` (subfolders included), `label:<text>` (text in the drawing), `type:board`, `type:canvas`, `type:project` or `type:command`, `pinned`, and `updated:<7d` (also `h`, `w`, `m`, `y`, `>30d` for older, or `today`). Put values with spaces in quotes: `in:"Q3 review"`.
* The palette lists projects, so you can jump to one by name.

### Reset the website

* **Reset browser…** in **All boards** (also **Reset this browser…** in the editor's main menu) deletes everything scratchy keeps in this browser: boards, projects, folders, images, history, trash, the sticker library, settings, the link to a mirrored folder and the offline copy of the site. It offers a backup ZIP first and asks you to type `reset`. Files on your computer are not touched, and other apps on the same web address (such as denr) keep their data. Other open scratchy windows stop saving and say why.
* If the workspace can't start (for example, its stored data is damaged), the error page offers the same reset.

### Website fixes

* An edit made while an earlier save was still being written could be lost: it was marked as saved, so if nothing changed after it, a reload brought back the drawing without it. It is now saved.
* A press on a button in the project bar (**＋ Detail board**, **Link to board…**, **Present** and the others) is no longer lost when the drawing is saved at that moment.
* **Split** works the first time. With only one board, it used to do nothing; it now opens a new blank board beside the current one.
* A board or slide opened for the first time, with no saved view yet, is zoomed to fit its drawing (never past 100%), so a new project's slide frame is all on screen.
* Slide thumbnails in the **Slides** filmstrip update after you draw, not only after a reload.
* The active tab of the stickers sidebar (Stickers, People, Templates, …) is readable again on the website; the workspace's tab highlight had leaked onto it.
* On phones, the top bar keeps **All boards**, the tabs and **＋**, and the tab strip is wider. **Split**, the palette button and the ⋯ menu are hidden there; the editor's main menu (Command palette, Version history), the explorer's ⋯ menus and double-clicking a tab still reach what they did.
* When the editor uses its phone layout (on a phone, or in a narrow R viewer or denr pane), the stickers button moves to the top of the right-hand tool rail, so Excalidraw's toolbar fits on screen.
* A template, sticker or person inserted while the sidebar is open lands in the part of the canvas the sidebar doesn't cover, at the same zoom.
* The ⋯ button on a board in **My sketches** opens that board's actions (Rename, Duplicate, Move to folder, Pin, Version history, Move to trash) instead of **All boards**.
* **Link to Markdown…** explains what linking does and asks before it converts the collection.

## R package

* `exc_mermaid()` now draws diagrams the way the editor does: flowcharts, sequence diagrams, mind maps, class, ER and state diagrams come out as the same native shapes, and every element is tagged with the diagram's code in `customData$scratchy$diagram`. Open the drawing in scratchy, or show it with `excalidraw()`, and it stays linked to its code both ways, like a diagram made in the editor.
* `exc_equation()` typesets TeX into an `exc_scene` from R through headless Chrome.
* `read_scratchy_project()` returns each slide's `board_id` and a `links` data frame of the links between boards.
* `scratchy_connect()` lets the website run a project's R chunks in your own R session, through a token-protected server on 127.0.0.1.

# scratchy 0.2.0

## Browser workspace & presentations

* **Left-sidebar Slide Filmstrip**: toggle between **Outline** and **Slides** in the project explorer to see 16:9 slide thumbnails with slide numbers and drag-and-drop slide reordering.
* **Split-view Rich Markdown editor**: edit `project.md` side-by-side with a live slide preview, quick-insert toolbar (`+ Slide`, `+ Sub-slide`, `Mermaid`, `Table`, `Callout`), `Cmd/Ctrl+Enter` apply shortcut, and a **Clean view** toggle that hides Scratchy ID comments while preserving identities.
* **Native Mermaid blocks, pipe tables & callouts in Markdown**: ` ```mermaid ` fences convert into editable Excalidraw shapes on the canvas, pipe tables draw as sketchy grids, and blockquotes draw as warm callout notes.
* **Quarto (`.qmd`) export**: export any Markdown project as a portable ZIP containing `slides.qmd` (`format: excalidraw-revealjs`), slide SVGs, and editable `.excalidraw` canvases.
* **Assemble decks from standalone boards**: select boards in **All boards** (or pick a folder) to create a new Markdown-managed slide deck without altering `My sketches`.
* **Searchable stickers sidebar**: search across all twelve bundled sticker libraries with visual previews and one-click insertion into the canvas (also available in the R htmlwidget and `denr`).
* **Command palette (`Cmd/Ctrl+K`)**, **side-by-side split-board editing**, and **automatic local folder mirroring** (in Chrome/Edge via the File System Access API, keeping ZIP backup in every browser).
* **Faster & cleaner presentations**: flicker-free preloaded slideshow with "Present from here", click/swipe navigation, `F` fullscreen and `B` blackout; optimized PowerPoint export that batches non-overlapping shapes into fewer PNG layers, normalizes colors, respects vertical alignment and reports slide-by-slide progress.
* **Bug fixes & polish**: themed modals replacing native `prompt()`, double-click inline rename, middle-click tab close, explorer drag-reorder drop indicators, filtered Move dialog, single-pass canvas-to-Markdown autosave, fixed `duplicateProject()` project ID tags, fixed stale link clearing, frame rename versioning, and secondary frame cloning.

## R package

* `read_scratchy_project()` reads browser-exported portable project ZIPs or mirrored project folders into R.
* `exc_pptx()` accepts a `scratchy_project` directly (producing editable vector PowerPoint slides) and gains an optional `notes` argument for speaker notes.
* `use_excalidraw_slides()` gains an optional `project` argument to scaffold a Quarto `excalidraw-revealjs` deck directly from a browser project.
* `exc_stickers()` gains a `query` argument for searching bundled stickers by name or library.

# scratchy 0.1.0

First public version, on GitHub with a browser version of the editor.

* The browser version keeps many drawings: named tabs, folders, pins,
  thumbnails and search inside drawings (**All boards**, Cmd/Ctrl+P). Open
  boards keep their own Undo. Version history, a 30-day trash and workspace
  ZIP backups recover work; restoring never overwrites what is there.
* Its project explorer holds projects of nested canvases written as one
  master Markdown document, editable from either side: headings are canvases,
  paragraphs, lists, code and images their content. Projects present as a
  browser slideshow and export to PowerPoint with editable text, to PDF, and
  to a portable ZIP.
* `Scratchy.mount()` gains optional `initialViewport`, `onStateChange` and
  `onLibraryChange`, `controller.set({ name })` renames without remounting,
  and `exportScene()` accepts a `frameId`. R and denr callers are unchanged.

* Renamed from excalidrawer to scratchy. Drawings tag what R generated in
  `customData$scratchy` (it was `customData$excalidrawer`).

* `excalidraw()` gains an scratchy sidebar (`extras = TRUE`, the button
  next to Library): the twelve sticker libraries, Open Peeps people, the style
  presets, Mermaid diagrams, and exports to PNG, SVG, editable SVG, a
  self-drawing animated SVG, `.excalidraw` and Obsidian `.excalidraw.md`.
* The editor's JavaScript is now one core, `Scratchy.mount()`, shared by
  the R widget, the browser version and denr's Sketch panel.
* Plots are read from svglite's output with a small built-in parser instead
  of xml2 (now only suggested): xml2's WebAssembly build crashes webR when it
  reads such SVG twice, which broke `as_excalidraw()` in denr. Conversions
  are unchanged.
* `exc_save()` to PDF falls back to R's `pdf()` device (text as outlines)
  where cairo can't load, as on macOS without XQuartz.
* GIFs from `exc_animate()` play the animation even on computers set to
  reduce motion (the recording emulates no preference).
* Cascadia Code is now Microsoft's own static Regular and Bold, unmodified,
  instead of instances made from the variable font (its name is reserved
  under the OFL). Text looks and measures the same.
* shiny and bslib moved to Suggests: only Sketch Studio and `exc_edit()` use
  them, so the package installs faster (also in webR).
* Sketch Studio offers the Penguins data only on R 4.5 and later, where
  the datasets package has `penguins`.

# scratchy 0.0.0.9000

First version.

* Excalidraw scenes in R: shapes, text, lines, arrows, freehand strokes,
  images, frames and groups, stored as Excalidraw's own JSON.
* Read and write `.excalidraw`, `.excalidrawlib`, Obsidian `.excalidraw.md`,
  and SVG/PNG images with the scene embedded.
* Offline rendering with rough.js and Excalidraw's shape logic (in V8) to
  PNG, JPEG, SVG and PDF; paper backgrounds and style presets.
* `exc_animate()` saves a scene as an SVG that draws itself (strokes traced in
  z-order, fills fading in, text written letter by letter), or as a GIF
  recorded in headless Chrome.
* `as_excalidraw()` and `sketch()` for ggplot2 and base graphics;
  `theme_excalidraw()` and Excalidraw colour scales; annotations placed with
  data values.
* The Excalidraw editor as an htmlwidget, with Shiny bindings, a proxy and the
  `exc_edit()` gadget; Mermaid conversion and exact exports via headless Chrome.
* Stickers from Excalidraw libraries, Open Peeps people, data-driven
  templates, D2 diagrams and the xkcd font.
* Sketch Studio (`run_sketch_studio()`), a Shiny app for hand-drawn charts.
* Quarto `excalidraw-revealjs` slides and PowerPoint export.
