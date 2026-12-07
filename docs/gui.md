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
rules, spell lists, bestiaries, individual records, or Markdown notes. Reorder
sections by dragging or with their Up/Down buttons. The Druid starter creates
an introduction, class/subclass section, spell list, and Wild Shape section.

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

Open **Homebrew subclasses** in the content library to create a subclass or copy
an existing template. Set its parent class, selection level, author, tags, features
and spell grants. Preview unsaved edits, save to your local library, then choose
**Add to book**. Saved subclasses can also be selected in a class section when
**Include homebrew subclasses** is enabled.

Draft edits stay in this browser until saved. Saved subclasses and their linked
features use stable IDs and are stored together in versioned bundles under
`private/homebrew/subclasses/`. Official source records remain unchanged.
Templates retain source licensing metadata. This editor stores your design; it
does not automatically balance subclass mechanics.

Run `npm run typecheck` and `npm test` for validation. The GUI test file compiles
browser assets and exercises search, saved projects, filter exclusions, ordering,
preview generation, PDF retrieval, and local-file restrictions in Playwright.
