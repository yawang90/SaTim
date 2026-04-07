library(jsonlite)
library(kstMatrix)
library(DAKS)

suppressMessages(library(jsonlite))
suppressMessages(library(kstMatrix))
suppressMessages(library(DAKS))
suppressMessages(library(base64enc))

tryCatch({
  input <- fromJSON(file("stdin"))
  data("pisa")
  result <- iita(pisa, v=1)
  sr <- kmiita2SR(result)
  b <- kmbasis(sr)
  sp <- kmunionclosure(b)

  file <- tempfile(fileext = ".png")

  png(file, width = 800, height = 600)
  plot(sp, vertexshape = NULL, colors = "white")
  dev.off()

  img_base64 <- base64encode(file)

  cat(toJSON(list(image = img_base64), auto_unbox = TRUE))

}, error = function(e) {
  cat(toJSON(list(error = as.character(e)), auto_unbox = TRUE))
})