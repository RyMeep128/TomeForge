# Introductory handbook QA

Reviewed December 1, 2026 using the pinned Homebrewery/Chromium pipeline and
independent Poppler rasterization of the exported PDFs.

| Publication | Total Letter pages | Introductory pages |
| --- | ---: | ---: |
| Three-topic pilots | 4, including credits | 3 |
| Standalone Druid introduction | 47 | 36 |
| Druid Handbook | 130 | 36 |
| Druid with sourcebooks | 180 | 36 |

All 34 requested topics appear once in order. Conditions and circle comparisons
each use two pages. The standalone publication adds an orientation cover,
contents, selected shared references, and credits.

## Verification

- TypeScript typechecking and all 25 tests pass.
- All four publications build with external rendering requests blocked and pass
  measured geometry, footer separation, navigation convergence, and Letter-size
  validation. Missing reference targets fail rather than printing placeholders.
- PDF text parity across all three introductions passes after accounting for
  final physical reference page numbers and footer folios.
- Every introductory PDF page was rasterized. Visual review found no clipped or
  missing text, overflowing columns, broken figures, or orphaned source-note pages.
- Pixel comparison found 32 introductory pages identical across editions. The
  four pages containing inline references were separately inspected in each
  edition. The final character-equipment wording and balanced contents received
  a further render check.
- Tests independently compare all recommended Wild Shape minimum levels with
  the shared creature filters, including Moon and ordinary movement restrictions.
- Source sections and relevant official errata are recorded in the source ledger.
  Optional rules and recommendations remain explicitly distinguished.

## Review artifacts and practical limits

`scripts/review-introduction.py` reproduces topic-order, text-parity, and raster
checks. Review images and its machine-readable report live in the ignored
`tmp/pdfs/introduction-review/` directory. Printable PDFs and build manifests live
in `output/pdf/`.

Existing all-publications spell/creature coverage gaps remain reported by the
build; completing this introduction does not imply that every supplemental
reference has structured library text. The sourcebook edition retains its
configured original PDF insertions.

A physical duplex print and binder-punch check has not been performed. Print
Letter at 100% with long-edge duplex and printer headers disabled.
