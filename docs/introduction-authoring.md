# Beginner introduction authoring

The 34 independently reusable topics live in `guides/2014/`. The general,
combat, magic, and Druid directories each contain a `section.brew` composition;
`guides/2014/introduction.brew` assembles all four in instructional order.
General and combat sections can be included by any class handbook. Include the
magic section for spellcasters or as an optional reference for other classes.
No general section depends on the Druid section.

## Build and review

```powershell
npm run build -- handbooks/introduction-pilots.brew
npm run build -- handbooks/druid-introduction.brew
npm run build -- handbooks/druid.brew
npm run build -- handbooks/druid-with-sourcebooks.brew
npm run typecheck
npm test
python scripts/review-introduction.py
```

The last command is an optional development QA tool requiring Poppler, pypdf,
and Pillow. It renders the actual PDF pages, makes paired review sheets, checks
the 34 topic headings in order, and verifies complete introduction text in both
integrated editions. It writes into `tmp/pdfs/introduction-review/`. Automated
checks supplement visual inspection; they cannot judge instructional clarity.

The standalone introduction includes 25 selected full shared entries supporting
its inline references. These are composed in
`handbooks/sections/introduction-references.brew`; they are not copied rules text.
The full books use their existing spell and creature sections instead.

The pilot acceptance gate is a clean measured build plus visual inspection of all
three pages at readable resolution. All three remain in the full introduction.
Pilot and final outputs include PDF, HTML, expanded Markdown, first-page PNG,
and hashed manifests. Subsequent builds remain offline.

## Page pattern

Each topic starts with a level-one title and a short `guide-lead` block explaining
its purpose. Introduce vocabulary before using it. Explain a rule's use, then
offer a complete example. End a section with an actionable reminder where useful.
Use a `guide-source` block for source sections and verified printed pages.

```markdown
# Topic Name

{{guide-lead
What this page helps a first-time player do.
}}

## One useful idea

Original explanation, with terminology introduced in context.

{{guide-example
**Worked example:** Show the dice, modifiers, comparison, and outcome.
}}

{{guide-note
**At the table:** A brief reminder or explicitly marked recommendation.
}}

{{guide-source
Rules: verified book, section, and printed page when established.
}}
```

Styles live in `guides/shared/styles/introduction.css`, loaded after the existing
print theme and included in build input hashes. Tables use a `guide-table` block.
Shared tables and original inline SVG diagrams are Markdown includes under
`guides/shared/`; these do not require network access or a broader asset allowlist.
Use viewBox-based SVG, readable labels, and an accessible description.

Do not wrap an entire topic in a layout container. Individual callouts, tables,
and figures are atomic; oversized wrappers cannot be safely split. Let prose
flow through the two measured columns. Use explicit column breaks only after
reviewing the result. Conditions and subclass comparisons deliberately use two
pages. The supplied topic numbers are ordering, not fixed folios.

## References and navigation

`<Include file="..." />` resolves relative to the file containing it. Use the
existing spell and creature components to print full entries. Use the new inline
form to refer to an entry already composed somewhere in the same book:

```markdown
Read <ContentRef id="wolf-srd51-2014" /> before transforming.
```

The compiler gets the name from the library, checks that the full entry exists
in the composition, and targets its first occurrence. Pagination resolves the
physical page, including inserted sourcebook pages. Unknown IDs, absent entries,
or unresolved final destinations fail with diagnostics. Inline links do not
insert entries or alter creature deduplication. Add a full reference entry to a
small standalone composition when adding a new inline target.

`tocDepth: 1` in the Druid book configurations keeps the printed contents focused
on topics. The default remains 2 for existing callers. Deeper heading destinations
remain available for PDF bookmarks. The renderer retains continuous physical
numbering and mirrors margins according to final page parity.

## Rules and maintenance

`data/research/introduction-sources.json` records authoritative source identities,
reviewed sections, explicit decisions, and the complete topic inventory. Downloaded
errata and extracted proprietary text stay in ignored temporary directories.
Do not commit proprietary excerpts. The research ledger records verification of
this introduction, not exhaustive verification of the existing content library.

Maintain original explanatory prose. Mark advice and optional rules clearly.
Preserve the shared SRD attribution. A supplemental spell's presence in the book
does not grant class access. When mechanics change, check both the explanatory
page and Rowan's consistent example sheet and resource calculations.

Print at Actual size / 100%, Letter, with printer headers disabled and long-edge
duplex. Generated pages retain 0.8-inch inner and 0.65-inch outer margins. A
physical print test remains necessary before a large print run.
