# Tomeforge

Define content once. Compose it anywhere. Publish it beautifully.

Open **Printables** in the content library for the three-page, fillable 5e
character sheet with TomeForge's parchment texture. It opens as a standalone PDF.
Print at Actual size / 100% on Letter paper. To generate it from the CLI, run
`npm run build:printables`; the result is `output/pdf/5e-character-sheet-parchment.pdf`.
The supplied original is preserved under `assets/printables/` and its form fields
remain editable in the parchment edition.

Run `npm run gui` to open the [local visual book builder](docs/gui.md): browse the
library, drag and arrange sections, filter spells and creatures, save projects,
and generate a paginated preview and PDF. The GUI uses the same publishing engine
as the CLI and never inserts original PDF pages.

The [2014 metadata catalog](docs/metadata.md) adds versioned content schemas,
ID-based relationships, source-aware class selections, and compatible homebrew
records. Generate it with `npm run metadata:migrate -- --private`; inspect remaining
extraction and verification work with `npm run audit:metadata -- --private`.

The [Magic Item Compendium](docs/magic-items.md) renders reusable item JSON into
an alphabetical book, with alternate rarity, item-type, and source groupings.
Build it with `npm run build:magic-items` or
`npm run build:magic-items -- --group rarity`. The current local transcription
contains 335 source-reviewed entries; broader publication coverage remains open.

Tomeforge is a local TypeScript publishing engine for **D&D 5e's 2014 rules**.
It imports reusable SRD and private sourcebook content, expands component-based book
compositions, paginates Homebrewery content, and assembles printable binder PDFs.
It uses Homebrewery's actual parser/themes without running its editor or database.

## Build a handbook

The [Rogue handbook](docs/rogue-handbook.md) reuses the shared beginner lessons
and components, adds all nine 2014 Rogue archetypes from the configured local
PDFs. Its spells and creatures live in the separate **Rogue: Arcane Trickster**
companion; the subclass itself remains in the main handbook:

```powershell
npm run build -- handbooks/rogue.brew
npm run build -- handbooks/rogue-arcane-trickster.brew
npm run audit -- rogue
npm run audit -- rogue-arcane-trickster
```

Major sections in both Rogue and Druid start on front-facing pages for duplex
binder printing. Use `<SectionBreak />` before a major section; ordinary
`\page` remains an ordinary page break. Divider backs match the normal parchment
and have no text or folios. Keep them in the print job.

Requires Node.js 24 and npm. Internet is needed for initial dependency/browser
installation; subsequent imports, audits, tests, and builds work offline.

```powershell
npm ci
npm run setup:browser
npm run import:srd
npm run build -- handbooks/druid.brew
```

The checked-in snapshot contains **319 spells and 322 complete creature records**.
Three incomplete upstream aliases remain recorded in the audit, rather than
being printed as invented stat blocks. SRD data is not the full PHB or the full
set of supplemental publications.

Outputs are in `output/pdf/`: PDF, paginated HTML, expanded Markdown, first-page
PNG preview, and a build manifest with input hashes and final page destinations.
All handbook pages use TomeForge rendering; source PDF insertions are rejected.
Open HTML inside this checkout so its
relative font/art paths remain valid. The PDF is portable.

```powershell
npm run compile -- handbooks/druid.brew
npm run audit -- druid
npm run typecheck
npm test
```

`audit` writes Markdown and JSON under `output/audit/`. It exits nonzero for
missing/unverified expectations or diagnostics. An incomplete coverage audit does
not prevent building available content. Invalid component references, missing
requested PDF pages, and publishing errors do prevent publication.

Check missing entries against D&D Beyond and Roll20 with
`npm run research:sites -- druid-with-sourcebooks`. This online research command
writes candidate links and access results under `output/research/`; it does not
import descriptions or change coverage. See [site research](docs/content-site-research.md)
for caching, trial runs, and result meanings.

The original `npm run import:sample` and five-spell composition remain available.
That sample now has one spell page plus one separate credits page.

## Import complete rules content

Use the SRD first, then local PHB entries for gaps. Xanathar and Tasha entries
needed by the current handbooks are transcribed into the private library.
Original source pages cannot be included in a handbook, even with the old
`allowOriginalPDF` setting. Source citations and provenance remain available.

Place local books under **`sourcebooks/`** and configure
`sourcebooks/registry.local.json` using the example registry. The directory,
`private/`, and `output/` are gitignored. Keep proprietary text out of the public
library. Printed-to-PDF mappings are used for extraction, not publication.

```powershell
npm run import:srd
npm run import:rules
npm run audit:content
npm run build:handbooks
```

The Python rules importer requires PyMuPDF and the local official SRD PDF.
Normal TypeScript builds use the resulting JSON and work without source PDFs.
The source-derived core inventory has 1,765 available, reviewed expectations,
including all 980 SRD entries and PHB gaps. `audit:content` reports missing content
and pending review separately and exits nonzero until both clear. Reimports apply
hash-bound corrections; changed source content requires a new review.

See [rules import, composition, corrections, and review](docs/rules-library.md).

## Compose with components

The Druid editions begin with 34 reusable beginner topics covering the game,
character creation, combat, magic, and the Druid. Core 2014 rules are the default;
optional features and recommendations are labeled. Build the three design pilots
with `npm run build -- handbooks/introduction-pilots.brew`, or the standalone
beginner companion with `npm run build -- handbooks/druid-introduction.brew`.
See [introduction authoring and QA](docs/introduction-authoring.md) for reusable
section compositions, page patterns, inline references, and PDF inspection.

```markdown
# A Druid Reference
<TableOfContents />

# Spells
<Include file="../guides/my-notes.md" />
<Spell id="guidance-srd51-2014" />
<SpellList class="Druid" includeSubclasses="true" includeOptional="true"
           groupBy="level" sortBy="name" />

# Forms
<Bestiary wildShapeLevel="6" circle="Moon" groupBy="CR" />
<Creature id="brown-bear-srd51-2014" />

Read <ContentRef id="brown-bear-srd51-2014" /> before transforming.

# Class Rules
<Class id="druid-class-srd51-2014" />
<Subclass id="circle-of-the-moon-subclass-phb-2014" />

<Index type="spells" />
<Index type="creatures" />
```

- **Includes:** nested `.md`/`.brew` files, relative to the including file. Cycles,
  missing files, and paths outside configured content roots are errors. Child
  references retain child file/line diagnostics.
- **Inline references:** `ContentRef` prints the library name and final physical
  page of a spell or creature composed elsewhere in the book, including forward
  references. It does not insert a full entry. Unknown or absent targets fail.
- **Spell filters:** `class`, `level`, `maxLevel`, `edition`, `source`, `ritual`,
  `concentration`, `includeSubclasses`, `includeOptional`, `groupBy="level"`, and
  `sortBy="name"`. Booleans are quoted `true` or `false`.
- **Creature filters:** `type`, `minCR`, `maxCR`, `allowSwim`, `allowFly`,
  `wildShapeLevel`, `circle="Moon"`, `summonableBy`, `edition`, `source`,
  `groupBy="CR"`, and `sortBy="name"`. CR accepts fractions such as `1/4`.
- **Summoning:** `summonableBy="Druid"` selects the union of curated relationships;
  a spell ID such as `conjure-elemental`, `find-familiar`, or `giant-insect`
  selects that relationship. Candidates do not waive the spell's other rules.
- **Wild Shape:** movement restrictions and Moon/base CR limits apply to the
  specified Druid level. Swarms are excluded. Seen-creature and campaign
  restrictions remain a DM/player determination, not an automatic legality check.
- **Reuse:** creature components print once per book; later selections become linked
  page references. Spell selections can deliberately repeat.

Base class spell lists come from the official SRD inventory rather than provider
class labels that can mix subclass grants with base access. Druid circle and
optional access use separately curated relationships. Non-base Druid access is
printed on the spell entry. Unavailable granted spell text is reported, and
unresearched class/summoning relationship requests fail explicitly.

Ordinary Homebrewery Markdown and explicit `\page` / `\column` directives remain
supported. Code examples and HTML comments are preserved. PascalCase tags are
reserved for Tomeforge components. The adapter is not a replacement for every
Homebrewery editor/theme feature.

## Pagination and navigation

The engine measures final print geometry in pinned Chromium. It fills two
columns, keeps headings with content, and moves whole spells/stat blocks when
possible. Oversized entries first use a full-width page, then continue between
paragraphs, traits/actions, list items, or table rows. Continued entries repeat
their name; tables repeat their header once per continuation page.

An indivisible paragraph, image, or unsupported layout container that exceeds a
full page fails rather than being clipped, shrunk, or silently truncated. Local
images must be available through the renderer's vendored asset allowlist; arbitrary
workspace files are not exposed by the rendering server. Missing/external image
requests fail.

Contents, alphabetical indexes, creature cross-references, PDF links, and
hierarchical bookmarks use final physical handbook pages, including divider
backs. Typed rules, class, subclass, race, background, feat, and equipment entries
support reusable components and inline references.

Generated pages use 10pt prose, Homebrewery's standard stat-block typography,
and 0.8-inch inner and 0.65-inch outer margins.
Print Letter at **Actual size / 100%**, with printer headers disabled, using
long-edge duplex. A physical print check is still needed before a large print run.

Attribution is removed from ordinary footers. The required SRD statement appears
once on a final credits page. Failed builds retain previous valid PDFs and write
a separate diagnostic screenshot when a page is available.

## Library, privacy, and coverage

| Location | Purpose |
| --- | --- |
| `compiler/` | Models, scanner, includes, filters, audit, pagination, PDF assembly |
| `data/open5e/` | Pinned provider snapshots and license notice |
| `data/research/` | Independent SRD class lists, curated Druid relationships, import review |
| `library/imported/` | Generated records; regenerate rather than hand edit |
| `library/custom/` | Manually maintained public records |
| `guides/`, `handbooks/`, `templates/` | Notes, compositions, and presentation |
| `manifests/` | Independent expected-content inventories and research status |
| `sourcebooks/` | Gitignored PDFs and local source registry |
| `private/` | Gitignored proprietary records, notes, and supplied reference guide |
| `output/`, `tmp/` | Gitignored publications, reports, and QA artifacts |

A book's adjacent `.book.json` can set `title`, `inventory`, `sourceRegistry`,
`includeRoots`, and `privateLibraryRoots`. Private records use the same edition-aware
model as public records. Their roots are explicit; duplicate IDs remain errors,
with no silent custom/import precedence. Do not commit proprietary content.

The supplied Druid printing guide seeds 204 expectations; three additional
circle/optional grant entries checked against your PHB bring the manifest to
**207 expectations**. Unknown pages stay unknown, and embedded chat citation IDs
are treated as unresolvable history.
Availability, inclusion, and research completeness are distinct. All-publications
Beast and Fey/Elemental coverage remains incomplete; the reference is not the
claim of exhaustive 2014 content coverage. The beginner introduction is separate
from the remaining all-publications inventory research.

See [architecture](docs/architecture.md), [Druid inventory notes](docs/druid-inventory.md),
and [third-party notices](THIRD_PARTY_NOTICES.md). Tomeforge's own distribution
license remains undecided; dependencies, artwork, fonts, and rules retain theirs.

## Maintenance and verification

`npm test` covers import integrity, filters, includes, auditing, pagination,
rejection of source-page insertions, navigation destinations, complete selected Druid text,
image failures, offline rebuilds, and preservation of valid outputs after errors.
Preview pixels and geometry must match repeated builds in the same pinned
environment. PDF timestamps/object bytes are not guaranteed identical.

`scripts/acquire-sources.py` and `scripts/acquire-srd.py` are explicit online
maintenance tools using Python's standard library. Normal Node builds never
invoke them. `scripts/research-srd.py` additionally requires PyPDF and the official
SRD PDF; `scripts/seed-druid-research.py` uses the private supplied guide. Their
checked-in results make neither Python nor remote services a runtime requirement.

Use Poppler for independent visual QA of the actual exported PDF:

```powershell
New-Item -ItemType Directory -Force tmp/pdfs | Out-Null
pdftoppm -f 1 -l 4 -scale-to 1000 -png output/pdf/druid.pdf tmp/pdfs/review
pdfinfo output/pdf/druid.pdf
```

## Reference integrity

Normal PDF builds now require reference preflight, bounded pagination convergence, and independent final-PDF navigation checks. See [reference integrity](docs/reference-integrity.md) for discovery, private-library migration, manual review, dependency policies, GUI controls, and audit commands. [Implementation results](docs/reference-integrity-results.md) record the actual migration, tests, successful books, and remaining review work.
