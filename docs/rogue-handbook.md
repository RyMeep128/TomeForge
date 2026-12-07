# Rogue handbook and Arcane Trickster companion (2014)

The Rogue books are two independent compositions with their own covers,
contents, physical numbering, configuration, coverage inventories, and PDFs.
Initial extraction needs the configured local PHB-2014, XGtE, and TCoE PDFs.
Subsequent builds use the generated public/private JSON library.
Proprietary PDFs and private records remain outside version control.

## What belongs in each book

**The Rogue Handbook** (`handbooks/rogue.brew`) keeps the shared general and
combat introduction, nine Rogue lessons, the complete Rogue class and all nine
subclasses, equipment, tools, shared rules, and optional feats. Arcane Trickster
remains fully present as a reusable private subclass entry. Its subclass comparison,
introduction, and appendix point readers to **Rogue: Arcane Trickster** for spells
and creatures. The core book composes no full spells or creatures and has no
spell/creature indexes.

**Rogue: Arcane Trickster** (`handbooks/rogue-arcane-trickster.brew`) contains the
shared magic lessons, two Arcane Trickster lessons, spellcasting rules and errata,
the spell selector, reusable spell entries, supplemental reusable entries, creature
references, optional expanded Wizard choices, and spell/creature indexes. It is
a companion to the main class handbook, not another copy of its beginner,
combat, equipment, or subclass chapters. This composition also loads the private
creature library for reviewed Brontosaurus and Stegosaurus reprints.

The shared magic topics are composed in `guides/2014/magic/topics.brew`.
The existing magic section wrapper retains its Part III label for Druid books;
the companion reuses the same topics under its own Part I label. No lesson text
or library records are copied to make the split.

## Reference maintenance

The companion preserves the reviewed library of 196 Wizard options through
level four, including four separately marked optional expanded-list choices,
and 28 complete creatures. Ankylosaurus remains an explicit reference gap.
A printed reference does not grant access or another known-spell choice.

Available SRD entries reuse existing components, including generic SRD names.
Supplemental spells and spirit templates render in TomeForge layout. Source pages
and unrelated neighboring entries are not inserted. Soulknife includes its p.65
continuation, and the Arcane Trickster progression table is reconstructed from
the supplied scan. Extraction remains pending source-image review.
Private dinosaur reprints retain their actual
2022 source labels instead of being represented as Volo transcriptions.

`data/research/rogue-spells.json` stores reviewed metadata and evidence.
Update `scripts/seed-rogue-research.py` and run it to regenerate the selector,
spell/creature compositions, and both book inventories. It writes names and
locators, never proprietary descriptions. Ordinary builds do not run this script.
The core audit includes class/rules and optional Thief/poison gaps. The companion
audit includes spell/creature expectations and unavailable setting supplements.
Moved content is not a missing expectation in the core audit.

The shared SRD import corrects dense all-zero save/skill placeholders only when
the independent legacy record confirms both sections are absent. Real sparse
+0 bonuses are retained. Each corrected component records its provenance.

## Build and review

```powershell
npm run typecheck
npm test
npm run build -- handbooks/rogue.brew
npm run build -- handbooks/rogue-arcane-trickster.brew
npm run audit -- rogue
npm run audit -- rogue-arcane-trickster
python scripts/review-rogue.py --book rogue
python scripts/review-rogue.py --book rogue-arcane-trickster
```

Build outputs in `output/pdf/` include PDF, HTML, expanded source, cover preview,
and hashed manifest for each book. Audits in `output/audit/` intentionally exit
nonzero while unavailable/unverified expectations remain. No all-publication
completeness claim is made.

The review script verifies odd physical section starts, entry-name retention,
absence of text/folios on divider backs, and that rendered backs match the
normal parchment. It creates labeled review sheets for visual inspection.

## Duplex sections and paper

Place `<SectionBreak />` immediately before a major section's heading, eyebrow,
include, or index. It closes the current page and starts subsequent content on
an odd physical page, inserting one even divider back only when needed.
Individual lessons retain ordinary page breaks. Consecutive/trailing markers
do not generate surplus backs.

Divider backs share the same parchment texture and color as normal generated
pages; they have no headings, folios, or other text. This is a global theme rule,
so both Rogue books, Druid editions, and other compositions use the same paper.
All handbook content uses the TomeForge page theme.

Backs count in page maps, links, contents, bookmarks, source badges, and mirrored
margins. Print the complete PDF at Letter, 100%, long-edge duplex and preserve
its divider backs. Each book starts at physical page 1; selected-range printing
needs a fresh sheet at the beginning of every section.

See [rules-library.md](rules-library.md) for generated-only publication, complete
core inventories, and the review gate. The Rogue seed script regenerates typed spell entries and spirit templates while
preserving aggregate coverage mappings.
