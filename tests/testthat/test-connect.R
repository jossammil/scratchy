test_that("chunks evaluate to text, errors and plots", {
  skip_if_not_installed("evaluate")
  env <- new.env()
  r <- connect_eval("x <- 1:4\nmean(x)\nmessage('hi')", env)
  expect_match(r$text, "\\[1\\] 2.5")
  expect_match(r$text, "hi")
  expect_null(r$error)
  expect_equal(env$x, 1:4)
  r <- connect_eval("stop('boom')\n1 + 1", env)
  expect_equal(r$error, "boom")
  expect_false(grepl("[1] 2", r$text, fixed = TRUE))
  r <- connect_eval("plot(1:3)", env)
  expect_length(r$images, 1)
  expect_match(r$images[[1]]$dataURL, "^data:image/png;base64,")
})

test_that("the connect server checks origin and token and runs code", {
  skip_on_cran()
  skip_if_not_installed("httpuv")
  skip_if_not_installed("evaluate")
  skip_if_not_installed("curl")
  env <- new.env()
  info <- suppressMessages(scratchy_connect(envir = env, open = FALSE))
  withr::defer(scratchy_disconnect(quiet = TRUE))
  expect_match(info$token, "^[0-9a-f]{40}$")
  call <- function(path, body, token = info$token, origin = "http://localhost:8770") {
    h <- curl::new_handle()
    curl::handle_setheaders(h, "Content-Type" = "application/json",
                            Authorization = paste("Bearer", token), Origin = origin)
    curl::handle_setopt(h, postfields = jsonlite::toJSON(body, auto_unbox = TRUE))
    res <- NULL
    pool <- curl::new_pool()
    curl::curl_fetch_multi(paste0(info$url, path), handle = h, pool = pool,
                           done = function(x) res <<- x, fail = function(e) stop(e))
    deadline <- Sys.time() + 20
    while (is.null(res) && Sys.time() < deadline) {
      curl::multi_run(timeout = 0.05, poll = TRUE, pool = pool)
      later::run_now(0.05)
    }
    expect_false(is.null(res))
    res
  }
  ok <- call("/eval", list(code = "y <- 2 * 21\ny"))
  expect_equal(ok$status_code, 200)
  expect_match(jsonlite::fromJSON(rawToChar(ok$content))$text, "42")
  expect_equal(env$y, 42)
  expect_equal(call("/eval", list(code = "1"), token = "nope")$status_code, 401)
  expect_equal(call("/eval", list(code = "1"), origin = "https://evil.example")$status_code, 403)
  expect_equal(
    rawToChar(call("/info", list(), origin = "https://jossammil.github.io")$headers) |>
      grepl(pattern = "access-control-allow-origin: https://jossammil.github.io", ignore.case = TRUE),
    TRUE
  )
})
