test_that("use_excalidraw_slides() sets up the extension and a deck", {
  dir <- withr::local_tempdir()
  out <- suppressMessages(use_excalidraw_slides(dir))
  expect_true(file.exists(out))
  ext <- file.path(dir, "_extensions", "excalidraw")
  expect_true(file.exists(file.path(ext, "_extension.yml")))
  expect_true(file.exists(file.path(ext, "sketchy", "plugin.yml")))
  expect_true(file.exists(file.path(ext, "sketchy", "rough.js")))
  expect_true(file.exists(file.path(ext, "fonts.css")))
  expect_match(paste(readLines(out), collapse = "\n"), "excalidraw-revealjs", fixed = TRUE)
  expect_message(use_excalidraw_slides(dir), "already exists")
})

test_that("the Quarto deck renders", {
  skip_on_cran()
  skip_if(!nzchar(Sys.which("quarto")), "quarto not installed")
  skip_if_not(requireNamespace("scratchy", quietly = TRUE) &&
                identical(find.package("scratchy"), normalizePath(system.file(package = "scratchy"))),
              "package not installed")
  dir <- withr::local_tempdir()
  qmd <- file.path(dir, "deck.qmd")
  suppressMessages(use_excalidraw_slides(dir, "deck.qmd"))
  writeLines(c("---", "title: Test", "format: excalidraw-revealjs", "---", "", "## Hi",
               "", "[word]{.rn-circle}"), qmd)
  res <- system2("quarto", c("render", shQuote(qmd), "--quiet"), stdout = TRUE, stderr = TRUE)
  expect_true(file.exists(file.path(dir, "deck.html")))
})

test_that("exc_pptx writes one slide per drawing and per frame", {
  skip_if_not_installed("officer")
  skip_if_not_installed("rvg")
  deck <- exc_scene(
    exc_frame(0, 0, 400, 300, "First", contents = exc_text("one", 20, 20)),
    exc_frame(500, 0, 400, 300, "Second", contents = exc_rect(520, 20, 100, 60, label = "two"))
  )
  f <- withr::local_tempfile(fileext = ".pptx")
  exc_pptx(list(exc_scene(exc_ellipse(0, 0, 100, 60)), deck), f, titles = c("An ellipse", NA, NA))
  doc <- officer::read_pptx(f)
  expect_equal(length(doc), 3)
  s <- officer::pptx_summary(doc)
  titles <- s$text[!is.na(s$text) & nzchar(s$text)]
  expect_true(all(c("An ellipse", "First", "Second") %in% titles))
  expect_false("NA" %in% titles)
  f2 <- withr::local_tempfile(fileext = ".pptx")
  exc_pptx(exc_scene(exc_rect(0, 0, 100, 50)), f2, vector = FALSE)
  s2 <- officer::pptx_summary(officer::read_pptx(f2))
  expect_true("image" %in% s2$content_type)
})

test_that("fonts install into a chosen folder", {
  dir <- withr::local_tempdir()
  paths <- suppressMessages(exc_install_fonts(dir))
  expect_true(all(file.exists(paths)))
  expect_true("Excalifont-Regular.ttf" %in% basename(paths))
})

test_that("read_scratchy_project() reads project folders and ZIPs into exc_pptx() and Quarto", {
  dir <- withr::local_tempdir()
  dir.create(file.path(dir, "canvases"), recursive = TRUE)
  s1 <- exc_scene(exc_rect(20, 20, 120, 60, label = "One"))
  s2 <- exc_scene(exc_ellipse(20, 20, 120, 60, label = "Two"))
  write_excalidraw(s1, file.path(dir, "canvases", "01-First--node1111.excalidraw"))
  write_excalidraw(s2, file.path(dir, "canvases", "02-Second--node2222.excalidraw"))
  writeLines(c(
    "---",
    'title: "Browser Deck"',
    "---",
    "<!-- scratchy:node node1111 -->",
    "# First slide",
    "<!-- scratchy:node node2222 excluded -->",
    "# Hidden slide"
  ), file.path(dir, "project.md"))

  proj <- read_scratchy_project(dir)
  expect_s3_class(proj, "scratchy_project")
  expect_equal(proj$title, "Browser Deck")
  expect_equal(length(proj$slides), 2)
  expect_true(proj$slides[[1]]$include)
  expect_false(proj$slides[[2]]$include)

  qmd_dir <- withr::local_tempdir()
  qmd <- suppressMessages(use_excalidraw_slides(qmd_dir, project = proj))
  expect_true(file.exists(qmd))
  expect_true(file.exists(file.path(qmd_dir, "slides", "slide-01.svg")))
  expect_match(paste(readLines(qmd), collapse = "\n"), "## First slide", fixed = TRUE)

  skip_if_not_installed("officer")
  skip_if_not_installed("rvg")
  pptx_file <- withr::local_tempfile(fileext = ".pptx")
  exc_pptx(proj, pptx_file, notes = "Speaker note for slide one")
  doc <- officer::read_pptx(pptx_file)
  expect_equal(length(doc), 1)
})

test_that("read_scratchy_project() lists links between boards", {
  dir <- withr::local_tempdir()
  dir.create(file.path(dir, "boards"))
  overview <- exc_scene(exc_rect(20, 20, 120, 60, label = "Details", id = "shape1"),
                        exc_rect(200, 20, 120, 60, label = "Elsewhere", id = "shape2"))
  overview$elements[[1]]$link <- "scratchy://board/board-b?element=target9"
  overview$elements[[3]]$link <- "scratchy://board/not-here"
  detail <- exc_scene(exc_ellipse(20, 20, 120, 60, label = "Inside", id = "target9"))
  write_excalidraw(overview, file.path(dir, "boards", "board-a.excalidraw"))
  write_excalidraw(detail, file.path(dir, "boards", "board-b.excalidraw"))
  manifest <- list(
    paths = list(),
    data = list(
      projects = list(list(
        id = "p1", title = "Linked", managed = TRUE,
        nodes = list(
          list(id = "n1", title = "Overview", level = 1, boardId = "board-a"),
          list(id = "n2", title = "Detail", level = 2, parentId = "n1", boardId = "board-b")
        )
      )),
      documents = list(list(id = "p1", source = "# Overview\n\n## Detail\n"))
    )
  )
  jsonlite::write_json(manifest, file.path(dir, "manifest.json"), auto_unbox = TRUE)

  proj <- read_scratchy_project(dir)
  expect_equal(vapply(proj$slides, `[[`, "", "board_id"), c("board-a", "board-b"))
  links <- proj$links
  expect_equal(nrow(links), 2)
  expect_equal(links$from, c("n1", "n1"))
  expect_equal(links$board, c("board-b", "not-here"))
  expect_equal(links$to, c("n2", NA))
  expect_equal(links$target_element, c("target9", NA))
  expect_equal(links$element[1], "shape1")
})
