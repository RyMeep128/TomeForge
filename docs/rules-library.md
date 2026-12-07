# Reusable 2014 rules library

Handbooks render reusable content through TomeForge. `<OfficialPDF>` is rejected
at its source file/line, including nested includes. `allowOriginalPDF` is deprecated
and cannot enable insertions. Source registries remain useful for extraction and
verification; handbook builds do not read the original PDFs.

## Import and audit

```powershell
npm run import:srd
npm run import:rules
npm run audit:content
npm run audit:content -- --public
npm run build:handbooks
```

The rules importer requires Python and PyMuPDF, the checksum-pinned official
SRD 5.1 verification copy at `tmp/pdfs/SRD_CC_v5.1.pdf`, and the configured local
PHB, Xanathar, and Tasha PDFs. Use `npm run import:rules -- --acquire-srd` to explicitly download the pinned
SRD verification PDF before importing.
Import and publishing work offline after acquisition.

Public SRD records are written under `library/imported/official-srd/rules`.
PHB and supplemental transcriptions are written under `private/content/rules-import`.
Provider spell/creature/item IDs remain stable; source reviews correct their content.
Names that differ between the SRD and PHB resolve through explicit equivalences;
the core inventory records the actual selected record ID.

The library includes SRD rules and all PHB gameplay/reference sections: races,
classes, subclasses, backgrounds, feats, equipment, spells, conditions, deities,
planes, and creature references. Supplemental extraction covers the existing
handbooks' requirements. It also includes Soulknife's p.65 continuation, which
the previous p.62–64 source packet omitted. Artwork and publishing front matter
are excluded. Proprietary text and source images remain gitignored.

## Compose

```markdown
<Class id="rogue-class-srd51-2014" />
<Subclass id="arcane-trickster-subclass-phb-2014" />
<Race id="elf-race-srd51-2014" />
<Background id="acolyte-background-srd51-2014" />
<Feat id="grappler-feat-srd51-2014" />
<Equipment id="weapons-equipment-srd51-2014" />
<Rules id="casting-a-spell-rules-srd51-2014" />
```

All typed entries accept `id`; `ContentRef` supports forward references to every
type. Shared prose entries print once, with subsequent selections linking to
their first full entry. Spells retain deliberate repetition. Private roots are
explicit in each book's configuration. Duplicate IDs remain errors.

## Coverage and review

The SRD inventory is public; the combined PHB/supplement inventory and extraction
diagnostics live under `private/reference`. `audit:content` writes JSON and
Markdown to `output/audit/core-content.*` (or `srd-content.*` with `--public`).
It separately reports missing records and pending source-image verification.
Independent count checks cover 319 SRD spells, 322 creature records including
explicit variants, 240 magic items, twelve classes, and nine races. PHB checks
cover 361 spells, twelve classes, nine races, forty subclasses, thirteen
backgrounds, and forty-two feats.

**Extraction is not finished editorial review.** OCR transcriptions and existing
provider entries without explicit verification remain pending. In particular,
PHB OCR can corrupt words, dice, and table cells. The audit exits nonzero until
records are reviewed; having every inventory row resolve does not clear that gate.
The current inventory covers whole sections as well as individual entries;
table and paragraph fidelity still requires comparison against source images.

Book inventories may use `recordIds` for aggregate expectations such as “Combat
rules.” Every listed ID must exist for availability and must be composed for
inclusion. Merely owning a source PDF never satisfies an expectation.

Build manifests include input hashes, source provenance, review state, and final
destinations. All publications contain generated pages and optional divider backs,
with SRD attribution once on the final credits page.

## Source review evidence

`data/research/source-reviews.json` binds each completed review to the source PDF
hash, printed pages, verification method, and the complete content hash. Loaders
reject a record edited after review. Corrections also apply during SRD reimport,
so provider errors cannot silently return. Private reviews use
`private/reference/source-reviews.json` and are hashed into private build manifests.

The verified public set contains 319 spells, 322 creatures, 240 magic items and
99 rules/equipment/class/race entries: 980 reusable SRD records. The combined
core inventory has 1,765 available expectations, zero missing records and zero
pending reviews. Shared SRD/PHB expectations resolve to the same SRD record.
All 95 selected supplement magic items, four supporting item rules and eight
selected MotM beasts also have hash-bound source reviews. This does not claim
coverage of every publication or every non-SRD DMG item.

Independent OCR readings of all 301 PHB gameplay/reference pages are cached
locally. Review also checked source images, table cells, paragraph continuations,
sidebars and spell-list membership; OCR agreement alone never clears the gate.
The PHB printing's differences remain explicit, including its unarmed-strike row,
gaming sets, shawm weight, and spell-list naming inconsistencies. Alphabet glyphs
are retained as three reusable figures, without inserting source pages.

Review scripts preserve their evidence and discrepancy reports. Run
`python scripts/review-srd-spells.py`, `python scripts/review-srd-items.py`,
`python scripts/review-srd-creatures.py`, or `python scripts/review-srd-prose.py`
for the corresponding source comparison, then
`npx tsx scripts/apply-source-reviews.ts` to materialize approved corrections.

## Corrections and migration

Keep source extraction overrides in `data/research/rules-overrides.json` for
public content or `private/reference/rules-overrides.json` for private content.
Each override contains `sourceHash` and `changes`; it does not approve review.
Record completed verification in the matching source-review ledger, binding the
original input, corrected output, source hash, printed pages, method and checks.
Source identity fields cannot be changed. Stale content fails instead of carrying
a review decision to another printing. All importers reapply matching proofs.

`npm run import:rules -- --migrate` regenerates the original migration compositions
from the source request/template snapshots in `data/research`. It refuses to
overwrite handbook edits made after its last migration. Ordinary reimports do
not modify compositions or inventories maintained by the handbook seed scripts.
The Rogue seed script also generates typed spell entries and spirit templates
and preserves aggregate coverage mappings. Builds reject source-page directives
from any authoring path.
