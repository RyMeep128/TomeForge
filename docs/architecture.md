# Tomeforge architecture

## Pipeline and interfaces

Pinned data → normalized content → source-aware composition → Homebrewery HTML
→ measured pagination → physical page map → PDF assembly.

The project stays on Node 24, TypeScript, Homebrewery's `marked-hbfm@1.0.3`,
pinned upstream themes, Playwright Chromium, and `pdf-lib`. It has no graphical
editor, application server/database, cloud account, or converter-generated
intermediate schema. The renderer's temporary loopback server serves an explicit
vendor-asset allowlist and denies external browser traffic.

`Content` is a spell, creature, or manually maintained Markdown rules/subclass
record. Existing records without `kind` retain spell compatibility. Stable
edition/source IDs are unchanged. Imported and manual records are independent;
duplicate IDs and unsupported editions fail instead of choosing an override.
`loadContent` supports explicitly configured private roots; `loadLibrary` remains
the original spell-only compatibility adapter.

The scanner emits text, typed component, and break tokens with source locations.
Recursive includes resolve through real paths inside configured content roots,
retain child locations, and report include chains on failure. Compilation emits
Markdown blocks, insertion requests, navigation nodes, and explicit breaks.
It also returns content references, include inputs, and coverage warnings.

## Data integration and coverage

The full pinned Open5e fixture set contains 319 spells and 325 creature rows.
Three incomplete aliases are explicitly excluded; the 322 complete creatures
join trait, action, attack, and legacy descriptive/legendary metadata. Raw inputs
are retained and checksummed. Normal imports perform no remote reads and never
write to manual content roots.

Base-class availability comes from independently extracted SRD 5.1 spell lists,
not a union of provider class labels. Druid base/subclass/optional relationships
are distinct. Non-base access is printed on entries. Missing known grant text is
reported; unsupported relationship research is an error. Summoning uses explicit
curated spell relationships with type/CR or named-form constraints, including
noted upcast ranges. These are candidate selections, not universal legality rules.

The expected-content manifest is independent of imported records. It preserves
the user's guide inventory, publication/page claims, and unknown pagination.
Audit reports distinguish structured availability, configured PDF availability,
actual book inclusion, missing expectations, and unfinished research. Local PDF
availability means the cited sheets exist and map, not that every guide claim or
printing has been independently rules-reviewed. Raw chat citation tokens do not
count as independently retrievable evidence.

## Layout and final destinations

Homebrewery renders contiguous Markdown into a hidden source tree. The paginator
places DOM blocks into explicit two-column Letter sheets using the final fonts.
Headings stay with content; explicit breaks are retained. This avoids relying on
CSS multicolumn scrollHeight to detect unintended extra columns.

Atomic components first try normal columns, then a full-width page. Oversized
components continue at semantic child boundaries with their identity/title
retained. Table row units merge into one table per fragment, with repeated headers.
Indivisible oversized content raises a diagnostic. Geometry validation measures
text, tables, images, component fragments, headings, and footer separation before
printing. Body text is never reduced to make a page fit.

Navigation is rebuilt using the preceding complete physical page map. Reserved
navigation page counts only grow, and a stable map is required within eight
passes. Cross-references and indexes include continuation destinations. The
physical map counts generated pages, original page placeholders, indexes, and
the final credits page. It also governs mirrored margin parity.

Original PDFs are resolved before rendering from a gitignored registry. Printed
page spans map explicitly to one-based PDF positions. Each original page replaces
its placeholder in the generated PDF and fits proportionally to the full Letter
sheet. The source's configured paper color fills unused strips; no additional
footer band reduces the original. CropBox/rotation are preserved in the
transformation. A small matching-paper badge carries the final handbook folio
near the bottom outer corner by default. Generated PDF destinations targeting
replaced pages are rebound. The registry supports `folioBottom` (24pt default)
and `folioAlignment` (outer/center); the supplied Xanathar uses center alignment at 16pt
to avoid both its original footer and low-running body text.
Hierarchical outlines use final page references.

HTML exports contain final generated layouts and labeled insertion placeholders.
The PDF is the authoritative assembled artifact. The PNG is a first-page browser
preview; independent Poppler rendering verifies actual PDF appearance.

## Reliability and licensing

Fonts and source images load before layout, including images made eager while
hidden. All asset failures and external requests reject publication. The
renderer/browser close on failure. Staged artifacts replace successful outputs
only after validation; a failed rebuild retains the previous valid publication.

The manifest records source hashes, included files, content records, private input
hashes, dependency lockfile, compiler/templates/research inputs, Node/Chromium
versions, layout geometry, page maps, insertion selections, and coverage warnings.
Reproducibility targets content, geometry, and pixels rather than PDF timestamps.

The required SRD attribution appears once on a final credits page. Dependency and
font/art notices stay in the repository. Proprietary text/PDFs and generated
private books remain gitignored. Engine licensing is undecided.

`marked-hbfm` currently depends indirectly on vulnerable `expr-eval@2.0.2`.
The pinned npm override uses compatible `expr-eval-fork@3.0.3`; rendering and
arithmetic behavior are tested. Upstream Homebrewery files remain unmodified.

## Boundaries

The Druid reference covers available material and the configured source packets.
The reusable beginner introduction is integrated into both editions. It does not
research every publication, apply all historical errata to the entire library
automatically, or decide DM-dependent availability. Its source review and errata
decisions are recorded in `data/research/introduction-sources.json`.
Unsupported oversized custom HTML/CSS containers fail rather than being guessed.

TTRPG Convert CLI remains a future adapter for authorized 5etools/Pf2eTools inputs.
Its source selection, templates, homebrew, and reprint handling should be reused
when that adapter is needed. Open5e import does not require Java or a fabricated
converter intermediate.
