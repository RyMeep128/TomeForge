# First milestone source review (historical)

This records the original five-spell milestone. Current book behavior is
documented in `architecture.md` and `druid-inventory.md`; attribution now appears
on a separate credits page and the full SRD library is imported.

Reviewed on 2026-12-01. This is a five-spell review, not a Druid coverage audit.

## Upstream projects

| Project | Inspected capability | Integration decision |
| --- | --- | --- |
| [Homebrewery](https://github.com/naturalcrit/homebrewery) | MIT application; V3 renderer uses `marked-hbfm`, explicit page breaks, and a Blank → 5ePHB theme chain | Reuse published parser and pinned theme files in a small print wrapper |
| [TTRPG Convert CLI](https://github.com/ebullient/ttrpg-convert-cli) | Apache-2.0 converter for 5etools/Pf2eTools JSON; primarily Obsidian Markdown | Reserve for compatible authorized inputs; not required for Open5e |
| [Converter configuration](https://github.com/ebullient/ttrpg-convert-cli/blob/main/docs/configuration.md) | Source filters, homebrew, reprint policy, and custom templates already exist | Reuse these capabilities when adding the adapter |
| [Open5e](https://github.com/open5e/open5e-api) | Separate `srd-2014` and `srd-2024` fixtures; SRD 5.1 document identifies `5e-2014` and CC BY 4.0 availability | Import an allowlisted five-spell 2014 snapshot directly |

The current Homebrewery application manifest requires Node >=26.4.0. Its
standalone parser works on this project's Node 24 target, avoiding a machine-wide
Node upgrade and full application setup.

Pinned Homebrewery revision: `c32dadfbc53f0dcdf23d2a6f53a3ee8300aa07ee`.
Pinned Open5e revision: `7d21c969d9290259a04ab678addc6c758f4ffa03`.
Exact fixture URLs and hashes are in `data/sources.lock.json`.

## Spell text verification

Compared the sample against the [official CC SRD 5.1 PDF](https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf),
linked from the [official SRD page](https://www.dndbeyond.com/srd).
The downloaded verification copy has SHA-256
`2504d2a0abb0a4d491a939be4f17910a2dde0312570ab8d208080225ccf0a1f0`.
It is a temporary QA input, not a runtime dependency.

| Spell | SRD printed page(s) reviewed | Result |
| --- | --- | --- |
| Druidcraft | 138–139 | Complete four-effect description matches; continuation crosses an SRD page footer |
| Guidance | 151 | Description, range, components, casting time, and concentration match |
| Healing Word | 153 | Description and higher-level scaling match; 2014 healing remains 1d4 |
| Resistance | 175 | Description, material component, and concentration match |
| Shillelagh | 179 | One provider transcription difference corrected to the official wording |

Shillelagh's raw Open5e description says “club or a quarterstaff”; the SRD says
“club or quarterstaff”. The importer removes that additional article through an
explicit, guarded correction and records it in provenance. Raw source remains
unchanged. Typography, capitalization, apostrophes, and list markup are normalized
for presentation; rules meaning is preserved. No other text corrections were
needed in the pinned sample.

The reviewed SRD pages above are QA references, not invented PHB page metadata.
Normalized spell records leave printed source page numbers absent because the
provider did not supply them.

## Acceptance checks

- The exported PDF is one 612 × 792-point Letter page with 10pt body text.
- PDF text extraction verifies all five complete descriptions, Healing Word's
  higher-level paragraph, and the full SRD attribution statement.
- Geometry checks enforce two columns, complete spell blocks, and binder margins.
- Two builds with external browser traffic blocked have matching layout geometry
  and preview PNG hashes. Source import and publishing require no remote fetches.
- Failure tests exercise unintended third columns, oversized content, missing
  images, external images, invalid references, duplicate IDs, edition conflicts,
  and source snapshot tampering.
- Final exported PDF is rasterized with Poppler and visually inspected. The PNG
  emitted by `build` is a print-media browser preview; Poppler is used separately
  to verify the actual PDF during QA.

For a manual repeat of PDF visual QA, install Poppler and run:

```powershell
New-Item -ItemType Directory -Force tmp/pdfs | Out-Null
pdftoppm -scale-to 1400 -png -singlefile output/pdf/five-spells.pdf tmp/pdfs/five-spells-proof
pdfinfo output/pdf/five-spells.pdf
```

Poppler and Python/PyPDF were used for this source/layout review. They are not
needed by `npm test` or the normal compiler/build commands.

Physical duplex printing and full-book content coverage are future validation
steps. This milestone deliberately makes no claim that the five-spell library
is exhaustive or that automatic pagination has been solved.
