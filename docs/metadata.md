# 2014 content catalog

TomeForge has a renderer-independent, versioned catalog for official 2014 rules,
compatible supplements, and homebrew. The common envelope and 21 content schemas
are defined by `data/schemas/content-v1.schema.json`. TypeScript declarations are
generated from the same definitions; run `npm run schema:generate` after changing
the schema generator, and `npm run schema:check` to check reproducibility.

## Sources, catalog exports, and corrections

Existing library records remain the transcription inputs. Their IDs, Markdown,
source-review hashes, correction overlays, and private roots remain authoritative.
The catalog normalizes them **after** applying existing source reviews, preserving
the complete reviewed record in `transcription`. It does not recalculate old
review evidence as if the new metadata had already been checked.

```powershell
npm run metadata:migrate -- --dry-run
npm run metadata:migrate
npm run metadata:migrate -- --private
npm run audit:metadata -- --private
```

The migration stages validated snapshots in `library/catalog/` and
`private/catalog/`. Immutable, content-addressed copies of the original inputs
go to `data/raw/transcriptions/` and `private/raw/transcriptions/`, respectively.
The manifest in `output/audit/metadata-private.json` (or `metadata.json`) records
input/output hashes and changes. Repeat runs leave unchanged snapshots alone.
Removed generated records are pruned only when their hashes still match the
previous manifest; edited exports and raw-copy tampering fail rather than being
silently overwritten. Private descendants remain private, including features of
private subraces.

Public snapshots are generated from the public-only graph, even during a combined
private migration. They do not require private publications to resolve their
references. Persistent ownership manifests beside each catalog survive cleanup
of `output/` and protect subsequent migrations in a fresh checkout.

Catalog files are materialized exports, not an independent editable source or
query cache. `loadCatalog` builds fresh records from transcriptions and metadata
overlays, so an importer cannot silently leave queries using stale metadata.
The npm import commands also regenerate snapshots after a successful import.
Calling an underlying Python importer directly requires running the migration
command afterward to refresh exported snapshots.

Keep transcription corrections in the existing source-review/override system.
Keep structured metadata corrections in `data/research/metadata-overlays.json`
or `private/reference/metadata-overlays.json`, keyed by stable record ID:

```json
{
  "example-subclass-id": {
    "sourceHash": "the-source-PDF-revision-hash",
    "inputHash": "the-catalog-enrichment-inputHash",
    "content": { "selectionLevel": 2 },
    "evidence": [
      {
        "field": "content.selectionLevel",
        "sourceHash": "the-source-PDF-revision-hash",
        "pages": [68],
        "method": "Compared against the printed source feature heading"
      }
    ]
  }
}
```

Both hashes must match. Overlays can also supply `metadata` (aliases, tags,
relationships, origin, author, replaces/replacedBy) and field-path `unknowns`.
Duplicate public/private overlays and stale evidence fail explicitly. IDs,
source identity, and transcription evidence cannot be replaced by an overlay.

## Unknowns and review

`null` means unknown, with a reason in `unknowns`: `not_extracted`, `not_stated`,
or `not_applicable`. `false`, `[]`, and `{}` assert known values, not defaults for
missing research. For example, a feat with unknown repeatability uses `null`.
2014 weapons have no mastery rule; their mastery field is explicitly inapplicable.

The audit groups records by source and type, independently reporting available
records, transcription review, unextracted fields, and metadata verification.
Its extraction backlog groups unfinished fields by record type with example IDs.
An independent class/subclass inventory checks complete class chapters in the
configured PHB, Xanathar, and Tasha sources, plus the public SRD. It contains
13 classes and 101 distinct subclass identities (113 publication entries).
Coverage distinguishes missing text from missing parent relationships; an empty
or partial imported library cannot declare those source lists complete. The
readable per-class report is `output/audit/subclasses-private.md` (or
`subclasses.md` for public-only checks).
Recreate that factual inventory with `npm run metadata:subclasses`, or add
`-- --check` to compare it against the configured local sourcebooks without
rewriting it. This is a metadata-verification command, not a publishing input
or a transcription importer. Missing subclasses remain absent until their text
is actually imported; no placeholder stat blocks or rules are generated.

Canonical subclass names are accepted as aliases without renaming existing IDs
or changing reviewed transcriptions. Exact inventoried subclass sections that
were stored as generic rules can be classified for the catalog and renderer
without altering their original records. Unknown homebrew or unrelated prose
is never classified by matching an official name alone.

Feature identities are retained in `data/research/feature-identities.json`.
Run `npm run metadata:feature-identities` before changing an extractor on an
existing library to retain its generated feature IDs. Correcting a feature's
level changes its metadata, not references already saved in a book project.
It exits nonzero while work remains. Successful conversion is not source review
or a claim that the full metadata enrichment milestone has been completed.

Automatic extraction currently structures progression tables, primary class
features, subclass parentage and table-based spell grants, racial/subracial
traits, background features, feat text, individual equipment and vehicle entries,
conditions, languages, and tables. Multiclass prerequisites are linked from the
source rules. Spell and creature facts already structured in the
library are carried forward. Unsupported prerequisites stay as explicit text
expressions. Additional structured facts require source-backed overlays; the
extractor never guesses that an unmentioned rule is false.

Verified metadata requires evidence and no remaining `not_extracted` fields.
Parent relationships and explicitly labeled feature levels can carry individual
source-hash-bound verification evidence while the rest of a record remains
unverified. Derived features and tables do not inherit their parent's aliases.
Overlay-driven verification additionally requires coverage of `content`, `source`,
`origin`, and `license`. Transcription review and metadata verification are
separate gates. Unknown fields and unresolved external references are visible
research work, not silently dropped content.

## Catalog queries and composition

```typescript
import { loadCatalog } from '../compiler/catalog-io.js';

const catalog = await loadCatalog({ privateRoots: ['private/content'] });
const spells = catalog.query({
  filters: { type: 'spell', 'content.classIds': 'druid-class-srd51-2014' },
  sortBy: 'content.level',
});
const sections = catalog.selectClass('druid', 'all', ['PHB', 'TCoE', 'XGtE', 'SRD51']);
```

Queries combine fields with AND and alternatives within a field with OR. Name,
alias, and description search is case-insensitive. Unknown filter values exclude
the entry and return diagnostics. Relationship traversal is cycle-safe; the
audit rejects ownership cycles, duplicate IDs, broken internal references, and
wrong target types. External references require explicit marking and remain
warnings. Publication equivalence is explicit; matching display names alone do
not merge records.

```html
<Class class="druid" subclass="all" />
<Class class="druid" subclass="circle-of-the-moon" />
<Class class="druid" subclass="none" />
```

The class block includes core rules and selected subclasses, without selecting
spells or creatures. Omitted `subclass` means `none`; `all` means available
official subclasses. Use `includeHomebrew="true"` to include homebrew. Existing
`<Class id="..." />` references continue to work and cannot mix selection attributes.

When equivalent publications exist, set `sourcePriority` in the adjacent book
configuration:

```json
{ "sourcePriority": ["PHB", "TCoE", "XGtE", "SRD51"] }
```

Unresolved source ambiguity fails with candidate IDs. `all` reports available
coverage; it is not a promise of every published subclass. Existing publishing
continues to render the authoritative full Markdown body, avoiding duplicated
feature text from the additional structured records.

`wildShapeEligibility` calculates ordinary/Moon Beast-form limits from creature
facts and Druid level. It returns eligible/ineligible/undetermined and retains
seen-creature and campaign conditions. It does not store creature eligibility
flags or implement the separate Elemental Wild Shape option. Prerequisite
evaluation similarly preserves clauses that cannot yet be evaluated.
`catalog.summonCandidates` uses the existing curated summoning relationships and
creature facts, returning candidates together with remaining spell restrictions.

## Homebrew authoring

`createHomebrewRecord` creates schema-compatible records with a UUID-based
`homebrew-` ID and required authorship. Populate subclass `parentClassId`, feature
links, levels, and grants using the same schemas as official content. Save local
records with unconfirmed redistribution permission under a private content root.
Public snapshot export requires explicit redistribution permission; origin alone
does not grant it. The authoring API does not claim balance or campaign approval.

The GUI subclass editor uses this schema and saves subclass/feature bundles in
`private/homebrew/subclasses/`. Each bundle has a format version and revision;
edits preserve record IDs and stale writes are rejected. The catalog expands
bundles into independent, reusable records. The publishing adapter combines
linked features and spell grants for display without duplicating their text.
