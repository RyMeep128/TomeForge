# Reference integrity implementation results

Validation run: December 7, 2026. This report contains aggregate results only; private transcription excerpts remain in ignored local reports.

## Implemented

The existing compiler, page map, navigation, sourcebook identity registry, schema generator, PDF assembler, manifests and GUI now share reference discovery/resolution and final-destination auditing. The implementation adds revision-bound reference metadata and sidecar migration, explicit dependency and external-citation policies, bounded convergence, independent PDF text/annotation/outline inspection, and manual GUI review with an audit-report link. Hidden-source anchor collisions and Unicode bookmark encoding were corrected. Every folio in a multi-page index entry now links to its matching occurrence or continuation.

The PDF verifier checks library content names independently of DOM-derived destination headings and inspects the first text in the destination's column. It also verifies every continuation represented by an inline page range. Synthetic corruption tests cover wrong-page links, wrong-entry coordinates on the correct page, missing named destinations, bookmark/TOC/index corruption, modified reference text, missing destination text, a faulty registry heading, and corrupted continuation content.

## Tests and checks

- Full existing and extended suite: **137 passing, 0 failing**.
- GUI suite after adding the final audit-report link: **14 passing, 0 failing**.
- TypeScript type checking, GUI bundling, schema regeneration check, and Git whitespace check passed.
- Public and private-inclusive migrations were repeated and produced byte-identical sidecars.
- Druid contents and inline-reference pages were rendered with Poppler and visually inspected.

## Available library migration

| Scope | Records scanned | References discovered | Resolved | Ambiguous / manual review |
|---|---:|---:|---:|---:|
| Public | 1,657 | 14 | 10 | 4 |
| Public plus configured private content | 3,356 | 110 | 19 | 91 |

The private-inclusive totals include the public subset; do not add these rows together. Two incomplete catalog drafts are included in discovery without being treated as publishable content. No missing targets, stale mappings, or unresolved-without-candidates were reported in this library scan. Ambiguous references are unresolved publication requirements until reviewed.

Original transcriptions were preserved. Public migration metadata is in `data/reference-resolutions.json`; private-inclusive metadata is in `private/reference/reference-resolutions.json`. Candidate suggestions are recomputed in audit reports, keeping sidecars compact. Actual private records were scanned and sidecar metadata was written; this is not a claim that all private sourcebooks have been semantically migrated or fully verified.

## Existing handbook builds

| Handbook | Result | Physical PDF pages |
|---|---|---:|
| druid-introduction | Verified | 49 |
| druid-with-sourcebooks | Verified | 191 |
| druid | Verified | 153 |
| five-spells | Verified | 2 |
| introduction-pilots | Verified | 4 |
| magic-items | Blocked: ambiguous Equipment chapter reference | — |
| rogue-arcane-trickster | Blocked: source-page locator in authored source-check notes needs review | — |
| rogue | Blocked: original sourcebook chapter references need review | — |

The five successful PDFs also passed separate post-build PDF inspection with matching PDF/manifest hashes. Each blocked attempt produced reference preflight diagnostics and retained its previous output. The batch command exits nonzero because these three books have required reference work; they are not labeled verified.

The Druid audit checks 43 TOC links, 314 index links, 25 inline links, 97 repeated-content links, 214 bookmarks, and 20 external citations, with zero issues. These are observed counts for this composition, not illustrative targets.

## Reports and manual work

- Aggregate machine-readable results: `output/reference-audits/implementation-summary.json`.
- Public library audit: `output/reference-audits/library.references.json` and `.txt`.
- Private-inclusive audit and the 91 pending reviews: `private/reference/audits/library.references.json` and `.txt`.
- Independent successful PDF reports: `output/reference-audits/<book>.references.json` and `.txt`.
- Latest publication-attempt diagnostics: `output/pdf/<book>.reference-audit.json` and `.txt`.
- Druid book-scoped standalone audit: `private/reference/audits/druid.publication-references.json` and `.txt`.

Use Book settings → Reference integrity to review selected library records, choose existing destinations, add missing content, or save explicit external citations. Authored guide/composition references still expose their file/field diagnostics during compilation and can use book-level revision-bound resolutions. No ambiguous chapter or source-page destination was guessed merely to make a handbook pass.

## Remaining limits

Discovery uses a conservative reference grammar. Unrecognized paraphrases, severely damaged OCR, missing chapter/section metadata, and contextual source nicknames can require additional patterns or manual mapping. The GUI panel covers selected library records rather than providing an editor for every included guide. PDF identity verification depends on extractable text; image-only targets, unsupported rotation/crop geometry, and alternate folio-numbering systems are not certified. See [reference integrity](reference-integrity.md) for the complete contract and operational details.
