# Third-party notices

Tomeforge's own distribution license is undecided. This does not replace any
third-party license. Do not apply a future engine license to imported rules,
fonts, or artwork.

## SRD 5.1 rules: CC BY 4.0

This work includes material taken from the System Reference Document 5.1
("SRD 5.1") by Wizards of the Coast LLC and available at
https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is
licensed under the Creative Commons Attribution 4.0 International License
available at https://creativecommons.org/licenses/by/4.0/legalcode.

The same statement appears once on the generated PDF/HTML credits page.
Tomeforge adapts formatting and normalizes metadata; spell descriptions,
higher-level rules, creature traits, and actions are retained. The documented
Shillelagh provider transcription correction matches the official SRD wording.
This attribution follows the SRD 5.1 preamble.

## Open5e

Open5e supplies structured spell/creature snapshots and document metadata. See
`data/open5e/open5e-license.md` for its complete provider notice. Its modified MIT
software license excludes third-party SRD content and artistic images. This
project imports no Open5e artwork; the selected rules use SRD 5.1's CC BY 4.0
release, not a blanket Open5e software license.

## Homebrewery and its assets

Homebrewery source: https://github.com/naturalcrit/homebrewery

Pinned revision: `c32dadfbc53f0dcdf23d2a6f53a3ee8300aa07ee`.

Copyright (c) 2016 Scott Tolksdorf. Full upstream MIT notice is preserved in
`vendor/homebrewery/license`. Vendored styles, fonts, and assets are unmodified;
Tomeforge print overrides live outside the vendor directory. Additional upstream
font/icon notices are retained in their original locations, including:

- `themes/fonts/Journal/LICENSE - PermanentMarker.txt`
- `themes/fonts/iconFonts/diceFont_license.md`
- `themes/fonts/iconFonts/game-icons_license.md`

Retain these notices when redistributing the vendor subset. The subset includes
fonts and assets referenced by the upstream themes, including assets unused by
the sample. Their provenance remains upstream; Tomeforge makes no independent
claim of ownership or blanket relicensing of them.

## npm dependencies

Installed package distributions preserve their own license files. Exact versions
and dependency licenses are recorded in `package-lock.json`.

| Package | Role | License |
| --- | --- | --- |
| marked-hbfm | Actual Homebrewery Markdown parser | MIT |
| less | Compile upstream themes | Apache-2.0 |
| playwright | Chromium PDF export | Apache-2.0 |
| pdf-lib | PDF assembly, page verification, and bookmarks | MIT |
| expr-eval-fork | Patched expression evaluator through npm override | MIT |
| pdfjs-dist | PDF text and scale verification in tests | Apache-2.0 |
| TypeScript | Type checking | Apache-2.0 |
| tsx | TypeScript command execution | MIT |

Chromium and its bundled components retain the notices shipped with the
Playwright-managed browser distribution.

## Investigated, not bundled

TTRPG Convert CLI (https://github.com/ebullient/ttrpg-convert-cli) is licensed
under Apache-2.0. It is documented as a future compatible-input adapter and is
not downloaded, run, or redistributed by this milestone.
