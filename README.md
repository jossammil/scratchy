# scratchy <img src="man/figures/stickers.png" align="right" width="220" alt="" />

<!-- badges: start -->
[![R-CMD-check](https://github.com/jossammil/scratchy/actions/workflows/R-CMD-check.yaml/badge.svg)](https://github.com/jossammil/scratchy/actions/workflows/R-CMD-check.yaml)
[![js](https://github.com/jossammil/scratchy/actions/workflows/js.yaml/badge.svg)](https://github.com/jossammil/scratchy/actions/workflows/js.yaml)
<!-- badges: end -->

**Hand-drawn charts, drawings and slides from R, in the style of [Excalidraw](https://excalidraw.com).**
scratchy reads and writes Excalidraw files and includes the Excalidraw editor (MIT-licensed); it
was called excalidrawer before its first release.

**[Try the editor in your browser](https://jossammil.github.io/scratchy/)**: no install, no
server, works offline · [R documentation](https://jossammil.github.io/scratchy/r/)

scratchy turns ggplot2 and base R plots into **editable Excalidraw drawings**.
It draws them offline in R with the same rough.js engine, seeds and handwriting
fonts that Excalidraw uses, so you get:

- hand-drawn PNG, SVG and PDF images for reports and Quarto documents;
- animated SVGs and GIFs of the drawing sketching itself;
- `.excalidraw` files to open and adjust by hand at excalidraw.com, in VS Code or in Obsidian;
- the real Excalidraw editor inside RStudio and Shiny;
- a point-and-click app, **Sketch Studio**;
- hand-drawn Quarto slides and PowerPoint decks.

> Not affiliated with or endorsed by Excalidraw.

![A bar chart drawn in Excalidraw style, with a sticky note, a callout and a box drawn on top](man/figures/hero.png)

## Install

```r
install.packages("scratchy",
                 repos = c("https://jossammil.r-universe.dev", "https://cloud.r-project.org"))
# or
remotes::install_github("jossammil/scratchy")
```

The JavaScript is prebuilt and committed, so neither Node nor Rtools is needed.
Sketch Studio and `exc_edit()` also need shiny, bslib and miniUI; Mermaid
conversion, exact exports, slides to PDF and GIFs need Chrome (through
chromote).

## Charts

Write normal ggplot2 code, then sketch it or turn it into an Excalidraw scene:

```r
library(ggplot2)
library(scratchy)

p <- ggplot(mpg, aes(class)) + geom_bar(fill = "#a5d8ff") +
  labs(title = "What do people drive?", x = NULL, y = "cars")

sketch(p)                                         # draw it hand-drawn style
ggsave("cars.png", sketch(p), width = 8, height = 5)

s <- as_excalidraw(p) |>                           # an editable drawing...
  exc_mark(x = "suv", y = c(0, 62), type = "box") |>   # ...annotated with data values
  exc_note("SUVs win!", x = "midsize", y = 52, to = c("suv", 50)) |>
  exc_callout("only 5 of these", x = "2seater", y = 5)

exc_save(s, "cars.png", scale = 2)                # PNG, SVG (fonts embedded) or PDF
exc_animate(s, "cars.svg")                        # an SVG (or GIF) that draws itself
write_excalidraw(s, "cars.excalidraw")            # open at excalidraw.com
write_excalidraw(s, "cars.excalidraw.svg")        # an image that stays editable
write_excalidraw(s, "cars.excalidraw.md")         # for Obsidian's Excalidraw plugin
s <- exc_edit(s)                                  # edit by hand, get it back in R
```

It works with almost any plot, including facets, flipped coordinates, pies,
boxplots, histograms and base R graphics (`as_excalidraw(~ hist(x))`).

![Six chart types drawn in Excalidraw style](man/figures/gallery.png)

Change the whole look with a preset (`whiteboard`, `xkcd`, `blueprint`,
`chalkboard`, `pencil`, `marker`), a paper background, a fill style or a
font:

```r
sketch(p, preset = "chalkboard")
exc_restyle(s, "blueprint") |> exc_save("blueprint.png")
as_excalidraw(p, fill_style = "cross-hatch", roughness = "cartoonist", font = "Virgil")
```

![The same scatter plot in the xkcd, blueprint, chalkboard and pencil presets](man/figures/presets.png)

## Drawings

Build scenes from Excalidraw's own shapes, read any Excalidraw file, and
render or edit it:

```r
exc_scene(
  exc_rect(0, 0, 160, 80, label = "Idea", fill = "yellow", fill_style = "solid", rounded = TRUE),
  exc_arrow(c(170, 300), c(40, 40), label = "becomes"),
  exc_ellipse(310, 0, 160, 90, label = "Chart", fill = "blue", fill_style = "hachure")
) |>
  exc_save("idea.png")

exc_mermaid("flowchart LR\n  Data --> Sketch --> Share")   # Mermaid -> shapes, editable both ways in scratchy
exc_equation("\\bar x = \\frac{1}{n}\\sum_i x_i")       # TeX -> an equation image
read_excalidraw("drawing.excalidraw") |> plot()
```

Add **stickers** from twelve Excalidraw community libraries (R icons, stick
figures, emojis, speech bubbles, sticky notes...) and **hand-drawn people**
from Open Peeps:

```r
exc_stickers()                         # what's available
exc_sticker_sheet("emojis") |> plot()  # preview a library
s |> exc_sticker("r-icons:1", x = 600, y = 20, width = 80) |>
  exc_peep(700, 20, seed = "Ada", face = "smile")
```

**Templates**: draw a card in Excalidraw with `{{placeholders}}` and fill it
from data, one image per row:

```r
exc_template_render("kpi-card.excalidraw", kpis, dir = "cards", file = "{metric}.png",
                    charts = list(trend = function(row) make_trend_plot(row)))
```

![A KPI card filled from data, with a sketched line chart](man/figures/template.png)

## Sketch Studio

```r
run_sketch_studio()
```

A point-and-click app around the live Excalidraw editor. Pick data, a chart
and a style; add notes, stickers, people and Mermaid diagrams; then export
PNG, SVG, PDF, `.excalidraw`, `.excalidraw.md`, `.excalidraw.svg` or the R
code for the chart. Changing a setting swaps only the chart, so anything you
drew by hand stays.

![Sketch Studio: chart settings on the left, the Excalidraw canvas with a chalkboard-style chart, a sticky note and a hand-drawn person on the right](man/figures/studio.jpg)

## Slides

```r
use_excalidraw_slides("talk")    # a Quarto deck using format: excalidraw-revealjs
# quarto render talk/slides.qmd, then exc_slides_pdf("talk/slides.html")
exc_pptx(list(p, s), "talk.pptx", titles = c("What people drive", "SUVs win"))

# a project exported from the website (portable ZIP or mirrored folder)
proj <- read_scratchy_project("my-project.zip")
exc_pptx(proj, "project.pptx")
use_excalidraw_slides("talk2", project = proj)
```

The Quarto format brings Excalifont, Excalidraw colours, paper backgrounds,
sticky notes, sketchy boxes and hand-drawn marks that you can reveal one click
at a time: `[word]{.rn-circle .fragment}`. PowerPoint slides hold the drawings
as editable vector shapes.

<img src="man/figures/slide-chart.png" width="49%" alt="A slide with an annotated hand-drawn bar chart on dotted paper" /> <img src="man/figures/slide-marks.png" width="49%" alt="A slide with words highlighted, circled, underlined and struck through by hand" />

## In the browser and in denr

The same editor runs without R.

**[jossammil.github.io/scratchy](https://jossammil.github.io/scratchy/)** is the
Excalidraw editor with scratchy's extras, and a workspace for many drawings:

- **Extras:** the twelve sticker libraries, Open Peeps people, the style
  presets, a template gallery, TeX equations, self-drawing animated SVGs and
  Obsidian `.excalidraw.md` files.
- **Two-way diagrams:** Mermaid flowcharts, sequence diagrams, mind maps, org
  charts and class, ER and state diagrams are drawn as native shapes and stay
  linked to their code. Drag, add, connect or rename shapes and the code
  follows; edit the code and the drawing follows.
- **Boards:** named tabs, folders, pins, thumbnails, links between boards
  (with breadcrumbs back), side-by-side split view and a command palette
  (Cmd/Ctrl+K). **All boards** (Cmd/Ctrl+P) searches titles and the text
  inside drawings, allowing typos and filters such as `in:`, `folder:`,
  `type:`, `pinned` and `updated:<7d`.
- **Projects and slides:** one Markdown document becomes nested canvases,
  edited from either side, with Mermaid, tables, callouts, equations and R
  chunks that run on request in webR or your own R session. Show them as a
  reorderable slide filmstrip, present them, or export PowerPoint (with
  editable text), PDF, Quarto or a portable ZIP that R reads with
  `read_scratchy_project()`
  ([how projects work](https://github.com/jossammil/scratchy/blob/main/dev/multi-board/projects-and-slides.md)).
- **Into a story:** *Send to story…* adds a drawing to a story in
  [RUMB](https://jossammil.github.io/rumb/) (maps) or
  [Story Studio](https://jossammil.github.io/story-studio/), open in another
  tab.
- **Your data stays with you:** drawings are kept in your browser, nothing is
  uploaded, and it works offline. Version history, a 30-day trash, ZIP
  backups and (in Chrome and Edge) mirroring to a local folder help recover
  work. **Reset browser…** in All boards deletes everything scratchy keeps
  in the browser, after offering a backup.

![The scratchy website: a project's slides in a filmstrip on the left, and a slide with a hand-drawn flowchart, a sticky note and a person](man/figures/website.jpg)

**[denr](https://github.com/jossammil/denr)**, the R workspace that runs in the
browser, has it as its **Sketch** panel: open and save `.excalidraw` files in
the workspace, put drawings into Quarto notes, and turn a ggplot into an
editable hand-drawn chart with one tap.

## How it works

The package keeps scenes as Excalidraw's own JSON, so files round-trip with
nothing lost. The native renderer runs a port of Excalidraw's shape code with
rough.js inside V8, then draws the strokes with grid and places text using
Excalidraw's font metrics. The editor widget is the real `@excalidraw/excalidraw`
0.18 bundle, served locally so it works offline. Plots are converted by
capturing them with svglite and rebuilding each line, box, point and label as
an Excalidraw element.

## Credits

Bundled third-party pieces keep their own licences (see `inst/COPYRIGHTS` and
`inst/fonts/LICENSES/`):

- rough.js (MIT, Preet Shihn)
- perfect-freehand (MIT, Steve Ruiz)
- lz-string (MIT)
- MathJax (Apache-2.0, The MathJax Consortium; equations)
- fflate (MIT; ZIP backup in the standalone browser workspace)
- mdast utilities (MIT), YAML (ISC), PptxGenJS (MIT), pdf-lib (MIT), and
  dependencies for the standalone project/slide workflow; the generated site
  includes `workspace/THIRD-PARTY-NOTICES.txt`.
- DiceBear with Pablo Stanley's Open Peeps (MIT code, CC0 art)
- the Excalidraw editor and the excalidraw-libraries stickers (MIT)
- Excalifont and Virgil (OFL-1.1)
- Comic Shanns (MIT)
- Caveat, Patrick Hand, Architects Daughter, Gochi Hand, Nunito, Lilita One and Cascadia Code (OFL-1.1)

## Development

The R code is in `R/`; the browser code is in `srcjs/` and is built with
esbuild into `inst/htmlwidgets/lib/excalidraw-widget/` (committed, so Node is
only needed to change the JavaScript). `DEVELOPER-GUIDE.md` explains how the
pieces fit.

```bash
cd srcjs
npm install
npm test         # unit tests for the browser code
npm run build    # rebuild the editor bundle and inst/js/peeps.js
```

```r
devtools::test()   # R tests (Chrome-dependent ones skip without Chrome)
```

GitHub Actions runs `R CMD check` on macOS, Windows and Linux, the JavaScript
tests, a check that the committed bundle matches its sources, browser tests in
Chromium and WebKit, and publishes the site.

*Frankensteined by MillJS.*

