#' Read a scratchy browser project
#'
#' Reads a multi-board project exported from the scratchy browser workspace as
#' a portable project ZIP (or an unzipped / mirrored project folder containing
#' `project.md` and `canvases/`). The returned `scratchy_project` can be passed
#' directly to [exc_pptx()] for editable vector PowerPoint slides or to
#' [use_excalidraw_slides()] for a Quarto presentation.
#'
#' @param path Path to a portable project `.zip` archive or a directory
#'   containing `project.md` and `canvases/`.
#' @return An object of class `scratchy_project` with `title`, `markdown`,
#'   `slides` (a list of slides, each with `id`, `title`, `level`, `include`,
#'   `board_id` and `scene`) and `links`: a data frame with one row per shape
#'   that links to another board (`from` slide, `element`, target `board`, the
#'   target slide `to` when it is in this project, and `target_element`).
#'   Board links look like `scratchy://board/<board id>` and are made in the
#'   workspace with "Link to board" or "Detail board". `board_id` is `NA` for a
#'   project folder without a manifest.
#' @export
read_scratchy_project <- function(path) {
  if (!is.character(path) || length(path) != 1 || !nzchar(path)) {
    cli::cli_abort("{.arg path} must be a single file or directory path.")
  }
  if (!file.exists(path)) {
    cli::cli_abort("Project path {.path {path}} does not exist.")
  }
  work_dir <- path
  if (!dir.exists(path)) {
    tmp <- tempfile("scratchy-project-")
    dir.create(tmp, recursive = TRUE)
    on.exit(unlink(tmp, recursive = TRUE), add = TRUE)
    utils::unzip(path, exdir = tmp)
    work_dir <- tmp
  }

  manifest_path <- file.path(work_dir, "manifest.json")
  md_path <- file.path(work_dir, "project.md")
  markdown <- if (file.exists(md_path)) paste(readLines(md_path, warn = FALSE), collapse = "\n") else ""

  if (file.exists(manifest_path)) {
    manifest <- jsonlite::fromJSON(manifest_path, simplifyVector = FALSE)
    projects <- manifest$data$projects %||% list()
    managed <- Filter(function(p) isTRUE(p$managed), projects)
    if (length(managed) == 0) {
      cli::cli_abort("No Markdown project was found in {.path {path}}.")
    }
    proj <- managed[[1]]
    paths <- manifest$paths %||% list()
    if (!nzchar(markdown)) {
      docs <- manifest$data$documents %||% list()
      doc <- Find(function(d) identical(d$id, proj$id), docs)
      markdown <- doc$source %||% ""
    }
    slides <- lapply(proj$nodes %||% list(), function(node) {
      rel <- paths[[node$boardId]] %||% file.path("boards", paste0(node$boardId, ".excalidraw"))
      canvas_file <- file.path(work_dir, rel)
      scene <- if (file.exists(canvas_file)) read_excalidraw(canvas_file) else exc_scene()
      list(
        id = node$id,
        title = node$title %||% "Untitled",
        level = as.integer(node$level %||% 1L),
        include = !isFALSE(node$include),
        board_id = node$boardId %||% NA_character_,
        scene = scene
      )
    })
    return(structure(
      list(title = proj$title %||% "Untitled project", markdown = markdown, slides = slides,
           links = project_links(slides)),
      class = "scratchy_project"
    ))
  }

  if (!file.exists(md_path)) {
    cli::cli_abort("Expected {.file project.md} or {.file manifest.json} in {.path {path}}.")
  }
  parse_project_dir(work_dir, markdown)
}

parse_project_dir <- function(work_dir, markdown) {
  lines <- strsplit(markdown, "\r?\n")[[1]]
  title <- "Untitled project"
  if (length(lines) >= 3 && identical(trimws(lines[1]), "---")) {
    end_fm <- which(trimws(lines[-1]) == "---")[1]
    if (!is.na(end_fm)) {
      fm <- lines[seq_len(end_fm) + 1L]
      t_line <- grep("^title\\s*:", fm, value = TRUE)[1]
      if (!is.na(t_line)) {
        title <- trimws(sub("^title\\s*:", "", t_line))
        title <- gsub('^"|"$|^\'|\'$', "", title)
      }
      lines <- lines[seq.int(end_fm + 2L, length(lines))]
    }
  }
  canvas_files <- list.files(file.path(work_dir, "canvases"), pattern = "\\.excalidraw$",
                             recursive = TRUE, full.names = TRUE)
  slides <- list()
  pending_id <- NULL
  pending_flags <- character()
  for (ln in lines) {
    m <- regexec("^<!-- scratchy:node ([A-Za-z0-9_-]+)(?: ([A-Za-z0-9 _-]+))? -->$", trimws(ln))
    parts <- regmatches(trimws(ln), m)[[1]]
    if (length(parts) >= 2) {
      pending_id <- parts[2]
      pending_flags <- if (length(parts) >= 3 && nzchar(parts[3])) strsplit(parts[3], " +")[[1]] else character()
      next
    }
    hm <- regexec("^(#{1,6})\\s+(.+)$", ln)
    hparts <- regmatches(ln, hm)[[1]]
    if (length(hparts) == 3) {
      node_id <- pending_id %||% paste0("slide-", length(slides) + 1L)
      short_id <- substr(node_id, 1, 8)
      hit <- grep(paste0("--", short_id, "\\.excalidraw$"), canvas_files, value = TRUE)[1]
      scene <- if (!is.na(hit) && file.exists(hit)) read_excalidraw(hit) else exc_scene()
      slides[[length(slides) + 1L]] <- list(
        id = node_id,
        title = trimws(hparts[3]),
        level = nchar(hparts[2]),
        include = !("excluded" %in% pending_flags),
        board_id = NA_character_,
        scene = scene
      )
      pending_id <- NULL
      pending_flags <- character()
    }
  }
  structure(
    list(title = title, markdown = markdown, slides = slides, links = project_links(slides)),
    class = "scratchy_project"
  )
}

# Shapes that link to other boards (scratchy://board/<id>?element=<id>).
project_links <- function(slides) {
  board_ids <- vapply(slides, function(s) s$board_id %||% NA_character_, character(1))
  pattern <- "^scratchy://board/([A-Za-z0-9_-]+)/?(?:\\?element=([A-Za-z0-9_-]+))?$"
  rows <- list()
  for (s in slides) {
    for (e in s$scene$elements) {
      link <- e$link
      if (isTRUE(e$isDeleted) || !is.character(link) || length(link) != 1) next
      m <- regmatches(link, regexec(pattern, link, perl = TRUE))[[1]]
      if (length(m) < 2) next
      hit <- which(board_ids == m[2])
      rows[[length(rows) + 1L]] <- data.frame(
        from = s$id,
        element = e$id %||% NA_character_,
        board = m[2],
        to = if (length(hit)) slides[[hit[1]]]$id else NA_character_,
        target_element = if (length(m) >= 3 && nzchar(m[3])) m[3] else NA_character_,
        stringsAsFactors = FALSE
      )
    }
  }
  if (length(rows)) return(do.call(rbind, rows))
  data.frame(from = character(), element = character(), board = character(),
             to = character(), target_element = character(), stringsAsFactors = FALSE)
}

#' @export
print.scratchy_project <- function(x, ...) {
  inc <- sum(vapply(x$slides, function(s) isTRUE(s$include), logical(1)))
  cli::cli_inform(c(
    "{.cls scratchy_project} {.val {x$title}}",
    "*" = "{length(x$slides)} canvas{?es} ({inc} included in slides)",
    if (NROW(x$links)) c("*" = "{NROW(x$links)} link{?s} between boards")
  ))
  invisible(x)
}
