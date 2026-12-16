#' Run the scratchy workspace's R chunks in this R session
#'
#' The scratchy website runs a project's R chunks (```` ```{r} ```` fences in
#' its Markdown) in R in the browser (webR). `scratchy_connect()` lets them run
#' here instead, with your packages, files and objects: it serves this session
#' on `127.0.0.1` (never on the network) and prints an address with a one-time
#' token. Paste the address into the workspace's command palette ("Connect to R
#' on this computer…"), or open the link it prints.
#'
#' Chunks are evaluated, in order, in `envir` with the evaluate package, while
#' R is otherwise idle (at the console prompt). Printed output, messages,
#' warnings and errors come back as text, and plots as PNG images. Only pages
#' from the scratchy site or from `localhost` can call the server, and every
#' call must carry the token. Anyone holding the token can run code as you, so
#' don't share it; stop the server with [scratchy_disconnect()], or by ending
#' the R session.
#'
#' @param port Port to listen on; by default a free one is chosen.
#' @param envir Environment the chunks run in.
#' @param site The workspace's address, used for the link and to allow its
#'   pages to connect.
#' @param open Open the workspace with the connection filled in.
#' @return Invisibly, a list with `url`, `token` and `link`.
#' @export
#' @examples
#' \dontrun{
#' scratchy_connect()
#' # ... run chunks from the workspace ...
#' scratchy_disconnect()
#' }
scratchy_connect <- function(port = NULL, envir = globalenv(),
                             site = "https://jossammil.github.io/scratchy/",
                             open = interactive()) {
  rlang::check_installed(c("httpuv", "evaluate"), reason = "to run workspace chunks in this R session.")
  scratchy_disconnect(quiet = TRUE)
  port <- port %||% httpuv::randomPort(min = 20000L, max = 40000L, host = "127.0.0.1")
  token <- connect_token()
  site_origin <- sub("^(https?://[^/]+).*$", "\\1", site)
  server <- httpuv::startServer("127.0.0.1", port, list(
    call = function(req) connect_handle(req, token, site_origin, envir)
  ))
  .connect$server <- server
  url <- sprintf("http://127.0.0.1:%d", port)
  address <- sprintf("%s/#token=%s", url, token)
  link <- sprintf("%s#r=%s&token=%s", site, utils::URLencode(url, reserved = TRUE), token)
  cli::cli_inform(c(
    "v" = "scratchy chunks can now run in this R session.",
    "i" = "Address for the workspace (command palette, {.emph Connect to R on this computer}):",
    " " = address,
    "i" = "Stop with {.run scratchy::scratchy_disconnect()}."
  ))
  if (isTRUE(open)) utils::browseURL(link)
  invisible(list(url = url, token = token, link = link))
}

#' @rdname scratchy_connect
#' @param quiet Don't report that the server stopped.
#' @export
scratchy_disconnect <- function(quiet = FALSE) {
  if (!is.null(.connect$server)) {
    httpuv::stopServer(.connect$server)
    .connect$server <- NULL
    if (!quiet) cli::cli_inform("Stopped serving this R session to the scratchy workspace.")
  }
  invisible(NULL)
}

.connect <- new.env(parent = emptyenv())

# 40 hex characters from the system's random source, without touching the
# session's random number stream.
connect_token <- function() {
  bytes <- tryCatch(readBin("/dev/urandom", "raw", 20L), error = function(e) NULL, warning = function(w) NULL)
  if (length(bytes) != 20L) {
    has_seed <- exists(".Random.seed", envir = globalenv(), inherits = FALSE)
    if (has_seed) {
      old <- get(".Random.seed", envir = globalenv())
      on.exit(assign(".Random.seed", old, envir = globalenv()), add = TRUE)
    } else {
      on.exit(rm(".Random.seed", envir = globalenv()), add = TRUE)
    }
    set.seed(NULL)
    bytes <- as.raw(sample.int(256L, 20L, replace = TRUE) - 1L)
  }
  paste(format(bytes), collapse = "")
}

connect_origin_ok <- function(origin, site_origin) {
  is.null(origin) || !nzchar(origin) ||
    identical(origin, site_origin) ||
    grepl("^http://(localhost|127\\.0\\.0\\.1|\\[::1\\])(:[0-9]+)?$", origin)
}

connect_reply <- function(status, body, origin = NULL) {
  headers <- list(
    "Content-Type" = "application/json",
    "Cache-Control" = "no-store",
    "Vary" = "Origin"
  )
  if (!is.null(origin) && nzchar(origin)) {
    headers[["Access-Control-Allow-Origin"]] <- origin
    headers[["Access-Control-Allow-Headers"]] <- "Content-Type, Authorization"
    headers[["Access-Control-Allow-Methods"]] <- "POST, OPTIONS"
    headers[["Access-Control-Allow-Private-Network"]] <- "true"
  }
  list(status = status, headers = headers,
       body = if (is.null(body)) "" else as.character(jsonlite::toJSON(body, auto_unbox = TRUE, null = "null")))
}

connect_handle <- function(req, token, site_origin, envir) {
  origin <- req$HTTP_ORIGIN
  if (!connect_origin_ok(origin, site_origin)) return(connect_reply(403L, list(error = "origin not allowed")))
  if (identical(req$REQUEST_METHOD, "OPTIONS")) return(connect_reply(204L, NULL, origin))
  if (!identical(req$REQUEST_METHOD, "POST")) return(connect_reply(405L, list(error = "use POST"), origin))
  auth <- req$HTTP_AUTHORIZATION %||% ""
  if (!identical(auth, paste("Bearer", token))) return(connect_reply(401L, list(error = "bad token"), origin))
  body <- tryCatch(
    jsonlite::fromJSON(rawToChar(req$rook.input$read()), simplifyVector = TRUE),
    error = function(e) list()
  )
  switch(req$PATH_INFO,
    "/info" = connect_reply(200L, list(
      version = paste(R.version$major, R.version$minor, sep = "."),
      scratchy = as.character(utils::packageVersion("scratchy"))
    ), origin),
    "/eval" = connect_reply(200L, connect_eval(as.character(body$code %||% ""), envir), origin),
    connect_reply(404L, list(error = "not found"), origin)
  )
}

#' Evaluates R code as a chunk: { text, error, images: [{ dataURL, width, height }] }.
#' @noRd
connect_eval <- function(code, envir = globalenv(), width = 960, height = 600) {
  res <- evaluate::evaluate(code, envir = envir, stop_on_error = 1L, new_device = TRUE)
  text <- character()
  images <- list()
  error <- NULL
  for (x in res) {
    if (evaluate::is.source(x)) next
    if (is.character(x)) {
      text <- c(text, sub("\n$", "", x))
    } else if (inherits(x, "recordedplot")) {
      images[[length(images) + 1L]] <- connect_png(x, width, height)
    } else if (inherits(x, "error")) {
      error <- conditionMessage(x)
    } else if (inherits(x, "warning")) {
      text <- c(text, paste("Warning:", conditionMessage(x)))
    } else if (inherits(x, "message")) {
      text <- c(text, sub("\n$", "", conditionMessage(x)))
    }
  }
  list(text = paste(text, collapse = "\n"), error = error, images = images)
}

connect_png <- function(plot, width, height) {
  file <- tempfile(fileext = ".png")
  on.exit(unlink(file), add = TRUE)
  if (requireNamespace("ragg", quietly = TRUE)) {
    ragg::agg_png(file, width = width, height = height, res = 120, background = "white")
  } else {
    grDevices::png(file, width = width, height = height, res = 120, bg = "white")
  }
  tryCatch(grDevices::replayPlot(plot), finally = grDevices::dev.off())
  bytes <- readBin(file, "raw", file.size(file))
  list(
    dataURL = paste0("data:image/png;base64,", jsonlite::base64_enc(bytes)),
    width = width, height = height
  )
}
