# Reference integrity

TomeForge keeps stable library identities separate from publication occurrences and physical PDF pages. Normal builds require reference preflight, measured pagination convergence, and independent final PDF inspection. A failed attempt does not replace the last verified PDF. Unresolved work elsewhere in the library does not block an unrelated book.

## Architecture and compatibility

The existing `ContentRef`, compiler selection references, catalog relationships, source reviews, printed-to-PDF mappings, pagination passes, navigation generation, PDF outlines, and manifests remain in use.

- `compiler/references.ts` discovers and resolves prose references, validates structured metadata, normalizes copies of renderable fields, and computes dependency closure.
- `compiler/reference-types.d.ts` defines the shared metadata contract. The native v1 catalog schema has an optional `pageReferences` property; legacy records may also carry this property. Existing records require no new fields.
- `compiler/reference-audit.ts` audits the public/custom/homebrew library, catalog-derived identities, and explicitly configured private roots. Incomplete catalog drafts are scanned without treating them as publishable content.
- `compiler/compile.ts` applies reference normalization to content copies, composition text, table Markdown, nested actions/traits, material descriptions, variants, sidebars, and footnotes. The original transcription and source-review hashes remain untouched. Native feature identities are attached to matching feature headings within their selected owner.
- `compiler/paginate.ts` extends the existing physical page map with destinations, measured links, and external citations. The same map feeds TOC rows, indexes, inline labels, and PDF bookmarks.
- `compiler/reference-pdf.ts` uses PDF.js to read the assembled PDF independently of the Chromium DOM and pdf-lib writer. It validates actual annotations, named destinations, outline entries, extracted reference text, and text near destination coordinates.

`compileFile` defaults to report mode so metadata audits and editing previews can inspect incomplete compositions. `build` explicitly selects strict validation; there is no CLI or GUI switch to bypass final PDF verification. A Markdown compilation is not a verified publication.

## Discovery and resolution

Recognized forms include page references and ranges, chapter/appendix references, named chapters, rules-for references, coordinated chapter references, explicit `ContentRef` components, and `tomeforge:` identity links. Matching tolerates case, whitespace, typographic punctuation, common page-digit OCR substitutions, and references in parentheses, tables, footnotes, and sidebars. Literal code, HTML attributes, comments, ordinary levels, currency, and damage expressions are excluded.

Known sourcebook abbreviations are normalized. Registry keys, labels, and optional `aliases` also identify future sourcebooks. Same-source references work with arbitrary source IDs. Printed source pages are compared with the library's printed `source.page`/`sourcePages`; they are never reused as handbook folios. Existing `mapPrinted` remains responsible for converting printed pages to source-PDF sheets when inspecting source documents. A PDF sheet index is not interchangeable with a printed page.

Automatic resolution requires a unique entry name in the surrounding reference context, a matching edition and source, and appropriate source pages when supplied. A single record on a source page is still insufficient by itself. Chapters without a uniquely identified section and pages containing several plausible records remain pending. Page ranges require span evidence or manual multi-target review.

Explicit bibliographies such as `PHB, p. 195` and `guide-source` blocks are external citations. In a multi-source bibliography, a folio belongs to the nearest preceding source label. Mixed-source prose without this bibliographic structure requires review. External folios use an italic citation style and are never emitted as handbook page links.

Each discovered reference stores its origin ID, field path and line, original text and offsets, surrounding context, source identity/edition/printed pages or chapter, candidate and target IDs, status, method, review state, and revision bindings. IDs are deterministic. Reviewed mappings are invalidated by changed reference text/source metadata, changed origin content revisions, missing targets, or changed target revisions. Obsolete saved references remain visible as stale audit work.

## Authoring

Existing components continue to work:

```md
See <ContentRef id="guidance-srd51-2014" />.
See <ContentRef id="guidance-srd51-2014" format="page" />.
See <ContentRef id="guidance-srd51-2014" occurrence="2" />.
```

The default named format includes the destination name and final folio. Continued entries display a measured page range. `format="page"` displays the starting folio only. A target that has not been included cannot publish under strict policy.

A reference without an explicit occurrence selects the first full occurrence in composition order. Repeated non-spell entries retain the existing deduplicated cross-reference behavior. Repeated full spell entries have separate occurrence anchors. Continuation fragments belong to their original occurrence; their physical page span does not include unrelated repetitions.

The existing visual homebrew reference picker emits stable identity links. The handbook builder's **Book settings → Reference integrity** panel shows selected-record origins, source metadata, candidates, and missing destinations. It supports searching the library, selecting multiple targets, saving a manual resolution, inspecting the origin, including missing records, and explicitly choosing an external citation. Resolutions belong to the saved project and travel in its book configuration. Guide includes are checked again during compilation; they are not expanded by the selected-record review panel.

Successful GUI jobs display their verified reference state. The preview provides a Reference audit link; reference-related failed attempts expose their diagnostic report while retaining the previous preview. The manifest contains the detailed final audit and dependency additions; failed builds retain separate diagnostics and the earlier successful preview.

## Policies and dependencies

Default: `strict`.

```json
{
  "referencePolicy": "strict",
  "referenceDependencyLimit": 50,
  "privateLibraryRoots": ["private/content"]
}
```

`include-dependency` explicitly authorizes a Referenced Content appendix. Closure is deterministic, deduplicated, transitive, cycle-safe, and bounded (50 additional records by default). Both first-hop and transitive additions count against the limit. Missing library records and unresolved/ambiguous dependencies still fail. Additions are listed in build warnings and `includedDependencies` in the manifest. The GUI can instead add individual missing targets to the outline for review.

`external-citation` permits explicitly reviewed external resolutions. It does **not** blanket-convert unknown references or guess a source. A per-reference external decision and identified sourcebook are required. Reviewed external decisions also work in strict books, since they are no longer internal dependencies.

Book-level overrides use `referenceResolutions`, keyed by deterministic reference ID. Use the GUI to bind current origin and target revisions; avoid hand-writing verification hashes.

## Commands and migration

```powershell
npm run audit:references
npm run audit:references -- --private
npm run audit:references -- --private-root path/to/library
npm run audit:references -- --book druid
npm run audit:references -- --pdf output/pdf/druid.pdf
npm run audit:references -- --pdf output/pdf/druid.pdf --manifest output/pdf/druid.manifest.json
npm run references:migrate
npm run references:migrate -- --private
npm run build -- handbooks/druid.brew --reference-policy include-dependency --reference-limit 25
```

Library auditing is independent of handbook generation. Pending work produces a nonzero library-audit exit status; a book audit evaluates its own included references and, if available, its generated PDF. Standalone PDF auditing requires a manifest with the destination/link registry; older manifests are unverified and require a rebuild. PDF/manifest hashes detect mismatched artifact pairs in addition to destination inspection.

Migration writes sorted sidecar metadata to `data/reference-resolutions.json` for public content or `private/reference/reference-resolutions.json` for a private-inclusive scan. It does not rewrite source transcriptions. Candidate suggestions are recomputed in audit reports rather than duplicating whole library ID lists in saved sidecars. Repeating it with unchanged inputs is byte-identical and does not duplicate references. A private-inclusive sidecar may also contain public references needed for that private library view; it stays private.

Public library reports are under `output/reference-audits/`. Private-inclusive reports are under `private/reference/audits/`; attempts to redirect these to a public directory are rejected. Reports include original text only in their local JSON files. Console summaries expose counts, IDs and categories instead of transcription excerpts. Publication reports sit next to the generated output as `<book>.reference-audit.json` and `.txt`. These are attempt diagnostics; the last successful manifest records the audit for the retained PDF.

Do not commit private sidecars, private transcriptions, source PDFs, failed diagnostic PDFs, or proprietary publications. Existing ignore rules cover `private/`, `sourcebooks/`, `tmp/`, and `output/`. Committed regression fixtures are synthetic; the public migration metadata comes only from the existing redistributable public library.

## Destination conventions and stabilization

`pageMap.destinations` is the authoritative final destination registry. An entry records:

- `contentId`: stable library identity when applicable.
- `occurrenceId`: full occurrence anchor, shared by continuation fragments.
- `sectionId`: current section identity.
- `physicalPageIndex`: zero-based PDF sheet index.
- `physicalPageNumber`: one-based sheet number.
- `displayedPageNumber`: a string, currently the same one-based physical folio used by existing TomeForge books.
- `physicalPageEndNumber`: final sheet of this occurrence, including continuations.
- `anchorId`: HTML/named-destination identity.
- `destination.x/y`: PDF points, origin at the bottom-left of an unrotated Letter page.

Measured CSS coordinates use 96 pixels/inch and are converted at 0.75 PDF points/pixel. Covers, blanks, section dividers and navigation expansion participate in the physical page map. Blank backs retain the existing unnumbered appearance while consuming a physical sheet.

Every navigation pass resolves labels from the previous complete measured map, then repaginates. Complete maps include link labels and geometry, so equal page counts alone cannot terminate stabilization. Consecutive identical maps succeed; cycles and the eight-pass bound fail with diagnostics.

Hidden source HTML is removed before printing, preventing its duplicate IDs from intercepting published destinations. Duplicate Homebrewery heading slugs for repeated spells receive deterministic occurrence suffixes. Content occurrence anchors remain authoritative. Bookmarks use exact heading coordinates and Unicode PDF strings.

## Independent verification and failure recovery

The verifier resolves annotation destinations through the saved PDF, including named destinations. It compares actual destination pages and coordinates, extracts text at the reference origin, checks displayed folios against the target occurrence, checks index headings on every listed page and independently identifies each continuation in a displayed page range, and extracts the expected heading near the destination. Content occurrence identity uses the library name carried into the entry inventory, independently of the DOM-derived destination heading, and checks the first text in the destination column. Each index folio has its own hyperlink to the matching occurrence or continuation. Older multi-folio links sharing a single destination are unverified and require a rebuild. Moving a link to a different entry on the correct sheet fails. Removing target text, corrupting a bookmark or named destination, deleting an annotation, changing reference text, and changing TOC/index targets also fail.

Required missing or unverified destinations never pass. A PDF with unexpected rotation, crop coordinates, dimensions, or unusable text extraction is reported as unverified rather than certified. External citations are checked against independently extracted PDF text. Unknown internal PDF annotations absent from the registry fail.

Output artifacts are staged only after successful checks. Promotion keeps rollback copies and moves the verified PDF last. A failed preflight, layout, convergence or PDF-reference check leaves the previous PDF in place. Failed PDF inspection can retain `<book>.failed.pdf` for local diagnosis; this is not a published artifact.

## Practical limits

Reference discovery is a conservative grammar, not a complete natural-language or OCR understanding system. Unrecognized paraphrases and severely damaged OCR need additional patterns or manually authored identity references. Audits report discovered candidates; their counts are not evidence that every possible semantic allusion in a sourcebook has been identified.

Automatic chapter/appendix numbering is not inferred from page positions alone. Where library metadata cannot establish an intended section, manual review is required. A feature embedded in an owner receives its stable identity only when the catalog relationship and feature heading match; otherwise include the separate feature record or review the source.

Independent destination identity uses extracted heading text and geometry. It cannot distinguish identical text with identical labels solely by semantic intent, and it does not perform OCR on image-only destinations. Such unsupported extraction cases fail when required. Verification covers generated Letter PDFs; rotated and nonstandard page geometry are deliberately unverified. Displayed folios currently follow the repository's existing physical-numbering convention; alternate Roman/restarted numbering would require extending that convention throughout rendering and verification.

The GUI review panel currently covers selected library records. Guide/composition diagnostics still identify their file and line during strict compilation and can use book-level resolution metadata. It does not provide a visual editor for every included guide file. Review the private audit before claiming full migration of a sourcebook.
