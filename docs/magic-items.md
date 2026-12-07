# Magic Item Compendium

The book uses custom TomeForge JSON and rendering throughout. Original PDF
insertions are disabled in its book configuration. Source PDFs are extraction
and verification inputs only.

The current local collection contains **335 item records**: 240 SRD 5.1 entries,
48 Xanathar entries, and 47 Tasha entries. All 335 have source-image review
evidence bound to their source hashes and corrected content. The four Xanathar
buying, crafting, scribing and selling rules are reviewed as well.
The full collection through December 2023 remains incomplete.

## Build and sorting

```powershell
npm run build:magic-items
npm run build:magic-items -- --group rarity
npm run build:magic-items -- --group category
npm run build:magic-items -- --group source
npm run build:magic-items -- --group none --sort rarity
```

The default PDF is alphabetical with letter headings. Category/source headings
sort alphabetically, with alphabetical entries within each heading. Rarity
headings follow Common, Uncommon, Rare, Very Rare, Legendary, Artifact, Varies.
Multi-rarity families stay together under Varies, appearing once. Indexes always
sort alphabetically. Alternate builds have distinct names in `output/pdf/`.

Reusable composition components:

```markdown
<MagicItem id="bag-of-holding-srd51-2014" />
<MagicItemList groupBy="rarity" sortBy="name" />
<MagicItemList category="Armor" rarity="rare" attunement="false" />
<ContentRef id="bag-of-holding-srd51-2014" />
<Rules id="using-magic-items-srd51-2014" />
<Index type="magic-items" />
```

`groupBy` supports `letter`, `category`, `source`, and `rarity`; omitting it
produces one sorted list. `sortBy` supports `name` and `rarity`. Category filters
accept either a full subtype or a category such as Armor. Rarity filters include
matching family options while retaining each family's complete mechanics.

## Reproduce and maintain data

Python extraction was checked with `pymupdf==2.2` and `Pillow==12.3.0`. Keep the supplied PDFs and verified page
mapping in place. Public SRD JSON lives under `library/imported/`; proprietary
item and rule transcriptions live under gitignored `private/content/` roots.
Do not move private text into the public library.

```powershell
# Explicit online acquisition of the pinned CC SRD item fixture:
python scripts/import-magic-items.py --acquire

# Offline regeneration from the pinned fixture and supplied PDFs:
npm run import:magic-items
npm run import:magic-item-rules
npm run audit:magic-items
npm run audit -- magic-items
```

Run `python scripts/review-magic-items.py` for destination checks and Poppler
renders of every page. Use `--book magic-items-by-rarity` or
`--book magic-items-by-category` for alternate editions; `--renderer pymupdf`
provides a faster second rendering engine for repeated visual inspection.

The last command deliberately exits nonzero while missing/unverified entries
remain. `audit:magic-items` produces the dedicated coverage JSON/Markdown and
refreshes the independent expected inventory. It also exports all included item
and supporting-rule records to `output/data/magic-items.json`, alphabetized by
name. `research:magic-items` explicitly
checks official source routes and chapter access and updates the official DMG
names checklist; it does not acquire descriptions from unavailable books.

The importer reconstructs source tables and keeps complete artifact entries.
Tasha's final table runs through p.137. An independent heading check found three
SRD families absent from Open5e: enhanced ammunition, armor, and shields; these
are transcribed directly from the official SRD. All 240 SRD entries have printed
page locators. The SRD does not supply the DMG artifact random property tables.

Generated private records include source hashes, page spans, and review notes.
Resolve OCR uncertainty against the source before marking a record reviewed.
Re-running extraction regenerates transcriptions, so record durable corrections
in the importer rather than editing generated JSON alone.

## Record shape

Magic items use `kind: "magic-item"`, stable `id`, `name`, `edition: "2014"`,
`category`, `rarity`, optional `rarityOptions`, `attunement`, complete Markdown
`body`, `aliases`, `reprints`, `srd51Status`, `reviewStatus`, `source`, and
`provenance`. Optional named `variants` and `states` render beneath their canonical
entry. Source and license metadata must describe the actual transcription input.

Missing items have metadata expectations, not empty printable magic-item records.
Publication-level research gaps are tracked separately: a missing source never
means that source contributes zero new items. The bibliography does not yet
establish complete organized-play or periodical coverage.
