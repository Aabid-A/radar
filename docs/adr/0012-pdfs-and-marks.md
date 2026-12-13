# 12. PDFs kept on the laptop, marks in the database in page coordinates

## Context

"Open PDF" left Radar for arXiv. Marks made in Files or Books stay on the iPad,
and the laptop never sees them (spec #142). The owner wants to read papers in
Radar on the iPad, draw on them with the Apple Pencil, and find the same
**marks** on the laptop. Radar in personal mode runs on the owner's Mac; the
iPad reaches it over the network. arXiv's PDFs can't be read by a page on
another site, so the browser can't load them straight from arXiv.

## Decision

- **PDFs are fetched once and kept on the Mac**, as `data/pdfs/<id>.pdf` beside
  the database in the git-ignored `data/` folder. The first open fetches the PDF
  from arXiv through the polite fetcher: arXiv's import interval, back-off on
  429 and 5xx, a 45-second limit, an 80 MB cap, and a check that the answer is a
  PDF. Later opens, from any device, read the copy. Radar serves it at
  `/pdf/<id>` from its own origin. A failed fetch keeps nothing, so the next
  open tries again, and the reader links to the original meanwhile.
- **Marks live in the database**, in a `marks` table (migration 26), per owner,
  paper and page. Personal mode has one owner on every device (#94), so each
  device shows the same marks. A mark has an id, a page, a kind (`pen`,
  `highlighter` today) and the rest as JSON by kind. Further kinds (typed notes
  #144, highlighted text #145) add rows of their own kind to the same table.
- **Marks are in page coordinates**: PDF points from the page's top-left corner
  at scale 1. The reader draws them as SVG over the page, scaled with it, so
  they stay on the text at any zoom and screen size. These are the coordinates
  of the page as shown: PDF.js's viewport at scale 1, with the page's own
  rotation (`/Rotate`) applied and y growing downwards. PDF user space starts
  at the bottom-left of the unrotated page, so an export (#146) must flip and
  un-rotate each point, for example with the viewport's `convertToPdfPoint`.
- **The reader saves changes, not whole pages**: marks added and ids removed,
  applied by id, sent a moment after the last change and retried until they
  arrive. Two devices drawing at once both keep their strokes.
- Personal mode only. The hosted site links to arXiv as before.

- **A text highlight (#145) keeps its words' rectangles, not their place in the
  text**: one rectangle per line in page coordinates, plus the selected words.
  PDF.js's text layer (rendered only for pages near the screen) is what the
  reader selects; where its words sit can change between PDF.js versions, so a
  highlight stored as positions in that layer could drift, while rectangles stay
  on the drawn words and an export can draw them as they are. The words are kept
  so a highlight can be found by what it says.

- **A marked-up copy (#146) is made on the laptop, each time it is asked for.**
  `/export/<id>` reads Radar's copy and the saved marks, draws them in with
  `@cantoo/pdf-lib` (the maintained fork of `pdf-lib`, whose last release was
  in 2022) and sends the file as a download. Nothing is kept: the copy and the
  marks stay as they are, and the next export has the newest marks. The iPad
  stays fast and never loads a PDF writer. Strokes use the reader's outlines
  (`src/pdf/mark-shapes.ts`) and colours; highlights are see-through with
  multiply, so the words stay readable. Page notes become PDF Text annotations
  ("sticky notes") in the marker's amber, with no drawing of their own:
  Apple's PDFKit (Preview, Files) draws a note's own drawing badly, and every
  reader draws a note icon anyway. The reader saves pending marks before it
  asks, so the export never misses the last stroke.

## Rejected options

- **Keep the PDFs in the database.** Tens of megabytes of blobs per week in
  SQLite or Postgres, and backups that grow with every paper read. Files are
  simpler and can be deleted by hand.
- **Load the PDF from arXiv in the browser each time.** arXiv doesn't allow it
  across origins, and the iPad would fetch the same file again on every open.
- **Store marks in screen pixels, or one JSON document per paper.** Pixels break
  at another zoom or screen size. A whole document per paper means the last
  device to save wins and a stroke made on the other is lost.
- **Keep marks in the browser.** They would stay on the device that made them,
  which is the problem this solves.
- **Write the marked-up copy in the browser.** A PDF writer in the iPad's page,
  and the whole PDF passed through it, for no gain: the laptop has both the copy
  and the marks.
- **Keep exported copies on disk.** They would go stale with the next mark, and
  an export takes a fraction of a second.

## Consequences

- `data/pdfs/` grows by a few megabytes per paper opened. Nothing removes old
  copies yet; deleting the folder is safe, and the next open fetches again.
- The copy is the version the paper was imported at. A newer arXiv version
  doesn't replace it.
- Marks belong to that copy. If a copy were ever replaced by another version,
  marks could sit on the wrong lines.
