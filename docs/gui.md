# Local book builder

Start the first-pass GUI with:

```powershell
npm run gui
```

Open the local URL printed in the terminal. The server binds only to
`127.0.0.1`; no account or hosted service is needed. Stop it with Ctrl+C.
Use `TOMEFORGE_PORT` to choose a fixed port if needed.

The left pane searches the reusable content library. Select multiple entries
and choose **Add selected**, or drag an entry into the book. Click an entry to
read its text, source, and review state. Existing metadata remains read-only.

The center pane contains the book's ordered sections. Add introductions, class
rules, feats, races, spell lists, bestiaries, individual records, or Markdown notes.
Reorder sections by dragging or with their Up/Down buttons. The Druid starter
creates an introduction, class/subclass section, spell list, and Wild Shape section.

Feats and Races sections let you select individual feats, races, and subraces.
Named spell grants and linked spell metadata automatically join each spell list,
including spells outside its class or level filters. Explicit spell exclusions
still apply. If the book has no spell list, one is generated at the end; use
**Customize spell list** to move or filter it. Removing a feat or race removes
spells that are no longer granted. Repeated grants appear once per spell list.
For open choices such as Magic Initiate or a High Elf cantrip, use **Choose
optional spells** in that section and follow the feature's restrictions.

The right pane edits the selected section. Spell and creature selections are
saved as filters, and individual matches can be excluded. Their actual
selection uses the same filter engine as publication. A maximum **spell level**
is distinct from the **Druid level** used by Wild Shape. Unknown rules or
unsupported relationship research produce visible errors or coverage notes.

**Book settings** controls the contents page, configured private library, and
publication preference. The default source order is PHB, TCoE, XGtE, then SRD51.
It also accepts a custom cover image (PNG, JPEG, or WebP, up to 12 MB). The image
fills the cover as a background; TomeForge's imprint, editable title/subtitle,
handbook label, and 2014 edition line remain overlaid in the Druid cover style.
Uploads stay in local private storage. Removing the image restores the text
title page. Covers are saved with projects and copied into each generated build,
so replacing an image does not alter a previously successful PDF.
Official subclasses are selected by default; homebrew inclusion is explicit.
The subclass selector shows available versus inventoried counts and lists
missing subclasses as disabled choices. For example, incomplete sourcebook
transcription is shown as missing text rather than silently claiming that the
available choices are every subclass. Counts follow the public/private library
setting; canonical subclass names also resolve legacy spelling aliases.
Source ambiguity, missing records, and invalid filters must be resolved before
building. Pending text/metadata verification remains visible and does not
prevent printing available content.

Projects autosave under `private/gui/projects/`. New/Open/Duplicate controls
manage these visual projects. If another tab changes a project, the GUI keeps
the local draft and offers reload or save-as-copy. Handwritten `.brew` books
continue to use the CLI; importing them into the editor is not part of this pass.

Choose **Generate preview** to run the real publishing engine in a background
worker. The interface shows queued/building/success/failure states. A successful
build supplies its paginated HTML and generated PDF. Changing the project or
refreshing the library marks the preview out of date; a failed build preserves
the previous successful preview. Successful build history survives server restarts.

Build artifacts live under `output/gui/<project-id>/<build-id>/`. Generated
compositions and record snapshots are build inputs, not editable project files.
The generic `<Entry id="..." />` component makes catalog-only features, subraces,
and equipment available to publishing while preserving their stable IDs and
source provenance. The build manifest records the selection snapshot hash.

No original PDF pages are inserted or exposed by the GUI. Original source PDFs
remain transcription/review inputs. The app serves only its own generated
artifacts and approved renderer artwork/fonts. Library details and book previews
use restricted iframes.

This first pass supports 2014 content and compatible supplements. General metadata
editing and character-sheet management remain outside this pass.

Open **Homebrew subclasses** for the focused subclass workshop. Move freely between
**Overview**, **Features**, **Spells**, and **Review**. The header shows your subclass
name; the library chooser opens saved subclasses. Optional source, artwork, tags,
and selection-level settings live under **Additional details**. Each parent class
appears once, with its source edition preserved for existing subclasses.

Start with a name, parent class, author, and lore. The smaller rich-text toolbar
provides text styles, bold, italic, lists, links, and undo/redo. **Insert** offers
tables and catalog references; row, column, and alignment controls appear when
you are editing a table. Markdown is generated automatically; find its view and
export commands in the header's **More** menu.

Feature cards are grouped by recommended level. Open a card to edit it, or use
**Add feature** to create one with its name field focused. Card **More** menus
contain same-level ordering, duplication, deletion, and editable starter templates.
Changing a level moves that feature; changing the parent class preserves features.
Recommendations use verified metadata and 2014 defaults for thirteen classes.
Parent choices still require an existing catalog record; this checkout has no
Artificer class record. Nonstandard levels remain allowed.

**Add content** inserts text, headings, lists, tables, spell tables, and references.
Blocks have their own action menus. The visual table builder has contextual row
and column menus and accepts pasted spreadsheet cells. Existing editor instances
stay mounted during section changes and feature reordering to retain text history.

In **Spells**, add a group, choose its class level and grant behavior, then check
spells to select them. Selected spells appear as removable chips; no Ctrl/Command
selection gesture is required. Search by name, expand secondary filters, or read
a formatted description. Additional class-list spells are separate from automatic
grants. Catalog IDs continue to drive spell access and references. Page references
require a full entry in the handbook; ordinary mentions do not.

Required errors appear after field interaction or an attempted save. **Review**
separates required fixes from optional suggestions; selecting a fix takes you to
the relevant field. **Save subclass** and Ctrl/Command+S save valid records to the
local library. Browser recovery drafts are separate: reopening after a reload
offers **Resume draft** or **Discard draft**. **Add to handbook** saves pending
valid changes first. **More → Preview handbook & PDF** also starts the existing
publishing worker for the current handbook, including its other sections.

The live preview stays alongside the editor on wide screens. Below 1100 pixels,
switch between **Editor** and **Preview**; below 760 pixels, navigation becomes
compact. **Print layout** uses the publishing adapter without generating a PDF.
The full paginated handbook and PDF still use the normal publishing engine.
Subtle section, menu, and feature transitions respect reduced-motion preferences.
Motion does not delay focus or saving, and text input is not animated.

Deleting a feature, block, table row/column, artwork, or spell group offers an
eight-second **Undo** inside the editor. Undo expires when saving, switching
documents, or making another structural change. Removing a spell group used by
spell tables offers to remove the group and linked tables together; Undo restores
both.

Saved subclasses remain version-1 bundles under `private/homebrew/subclasses/`,
with stable IDs, revision checks, licensing, and private boundaries preserved.
Canonical catalog Markdown remains the publishing input. No migration or new
storage service is required. Unsupported legacy constructs remain in a protected
source section with a visual area for additions. Artwork stays local in the bundle
(PNG/JPEG/WebP, up to 1.2 MB). There are no external editor assets or accounts.

After updating the editor, restart `npm run gui` to load the new authoring API.
The menu also tolerates older running servers that omit reference metadata.
The browser build bundles Tiptap's core, starter kit, Markdown and table
extensions with esbuild. Tiptap was selected for its reusable rich text commands
and maintained extensions; the Markdown adapter is isolated behind
`editor/rich-text.ts` because it does not support every publishing dialect.

Run `npm run typecheck` and `npm test` for validation. The GUI test file compiles
browser assets and exercises search, saved projects, filter exclusions, ordering,
preview generation, PDF retrieval, and local-file restrictions in Playwright.
