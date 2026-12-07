> Current publication policy: source pages are never inserted. The sourcebook
> edition now uses reusable SRD/PHB/Xanathar/Tasha records. Local PDF availability
> alone cannot satisfy an audit expectation. See [rules-library.md](rules-library.md)
> for extraction coverage and outstanding source-image review. The original guide
> locators below remain useful as research history.

# Druid reference inventory and reusable content

The user-supplied **Druid Compendium Printing Guide — D&D 5e 2014 Rules** is
retained under `private/reference/`. Its metadata seeds the public expected
manifest; the private original is not required to build or audit checked-in data.
Its old chat citation IDs are not usable source links and are not reproduced as
verified citations. Unknown pages remain absent rather than guessed.

The guide supplies 204 expectations: PHB/Xanathar spell entries, seven circles,
spirit spells, and named supplemental Beast candidates. Three further
circle/optional grants checked against the supplied PHB (Aura of Life, Aura of
Vitality, Elemental Weapon) bring the manifest to 207. Status `guide-listed`
means the inventory supplies a page claim; it is not a claim of independent
verification. `unverified` preserves explicit gaps/provisional pagination.
Subclass and Summon Beast spans are retained where multiple pages are required.

Base-class spell availability is independently extracted from the official
[CC SRD 5.1](https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf),
printed pages 105–113. That inventory contains 778 class/spell associations.
Druid circle tables and optional grant metadata are curated separately from
PHB 68–69, Tasha 35–40, and the SRD Land tables. The PHB Underdark terrain is
supplemental to the SRD selection. Spell descriptions are not inferred from names.

## Two compositions

`druid.brew` is the offline SRD-based reference. It includes available Druid
base/circle/optional spells, Beast forms through Moon level 20 limits, the four
Elemental Wild Shape forms, and curated summoning references. Swarms are excluded
from form/summoning selections. Every form still requires the applicable class,
spell, seen-creature, and DM/campaign conditions.

`druid-with-sourcebooks.brew` adds these original page packets when local PDFs are
configured:

| Source | Printed pages | Purpose |
| --- | --- | --- |
| PHB 2014 | 64–69, 208 | Class, Land/Moon, and original spell list |
| Xanathar | 21–26 | Dreams/Shepherd and Learning Beast Shapes |
| Tasha | 35–40 | Optional features, Spores/Stars/Wildfire |
| PHB 2014 | 216–217, 237, 240, 246, 282, 284 | Non-SRD base/circle/optional spells and familiar reference |
| Xanathar | 150–152, 154–160, 162–165, 168–171 | Supplemental Druid spell pages |
| Tasha | 109–112 | Summon Beast/Elemental/Fey and their spirit blocks |

Whole original pages can contain neighboring spells already printed as generated
entries. This is a consequence of retaining source pages intact; creature
components themselves still deduplicate globally. The guide's large PHB spell
packet is not printed again in full because the generated SRD compendium covers
most of it.

The supplied PHB/Xanathar/Tasha files were inspected for their front matter and
printed numbering: printed page `n` is PDF sheet `n+1`. The supplied Multiverse
file uses sheet `n` for printed `n` in the inspected body pages. These mappings
are explicit in the private local registry and must be rechecked for other scans.
Registering a book does not automatically add its pages.

Eight reviewed Multiverse Beast reprints are now transcribed into
`private/content/motm/`: Brontosaurus, Deinonychus, Dimetrodon, Hadrosaurus,
Quetzalcoatlus, Stegosaurus, Velociraptor, and Dolphin (printed pp. 95–97).
The sourcebook composition loads that private library, so its existing Beast
filter inserts them, its summoning selections link back to them, and the creature
index includes them. Source labels distinguish these 2022 reprints from VGM.
The public SRD-only composition does not load private content.

`acceptedReprints` on an expectation is an explicit publication choice, not a
global rule equating matching names. The audit retains the original expected
source and reports which structured publication supplied it. These eight records
reduce this workspace's sourcebook-book gaps from 45 to 37. Proprietary
transcriptions and their local import helper remain gitignored.

## What the audit means

- **Available structured:** a matching, valid 2014 library entry exists. SRD 5.1
  equivalents satisfy PHB expectations; later-source versions are not implicitly
  substituted by matching names alone.
- **Available source pages:** the configured local PDF contains the mapped cited
  sheet/span. This does not independently verify all wording, errata, or guide
  page claims.
- **Included:** the entry was selected as a component, or its cited source span
  was actually selected for assembly. Availability alone does not mean inclusion.
- **Missing:** neither a matching library entry nor usable cited PDF pages are
  available. Unknown pagination stays unverified even if the book is supplied.
- **Research:** category notes remain authoritative about coverage scope. Meeting
  every recorded expectation still does not prove exhaustive publication coverage.

The default references do not include a complete shapechange monster compendium,
all adventure variants, or every Fey/Elemental at every upcast level. The guide
explicitly leaves those areas unfinished. Multiverse replacement/reprint mapping
and historical errata outside the eight selected reprints need individual review
before replacing legacy forms.

Three incomplete Open5e aliases (Donkey, Elf/Drow, and Gnome/Deep Svirfneblin) are
preserved as raw inputs but excluded from printable records. The complete Mule,
Drow, and Deep Gnome entries remain available. Import review reasons appear in
the audit; no hit dice, inherited traits, or CR values are invented for aliases.

Add independently supported expectations to `manifests/druid.json` and update
research status as new evidence arrives. Keep proprietary full text under private
roots or use explicitly mapped source pages. The finished beginner handbook and
physical print check are subsequent content/production work.
