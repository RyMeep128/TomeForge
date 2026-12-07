import { richText, markdownPreview, escapeHtml as esc } from './rich-text.js';
import { contentBlocks } from './content-blocks.js';
import { spellPicker, type SpellChoice } from './spell-picker.js';
import { diagnostics, generatedMarkdown, featureProgressions, inlineReferenceIds } from './authoring-model.js';
import { enter, disclosure, positions, settle, reducedMotion, closeMenus, setExpanded, type EditorActions } from './authoring-ui.js';
import type { SubclassDraft, SavedSubclassDraft, SubclassFeatureDraft, SubclassGrantDraft, ContentBlock } from '../compiler/homebrew-subclass-types.js';
import type { RecordSummary } from './types.js';
interface AuthoringOptions {
  classes: (RecordSummary & { selectionLevel: number | null; featureLevels: number[] })[];
  templates: RecordSummary[]; spells: SpellChoice[]; references: RecordSummary[];
}
interface Host {
  api: <T = any>(path: string, data?: unknown, method?: string) => Promise<T>;
  notice: (text: string) => void; saved: (version: number) => Promise<void>;
  add: (record: RecordSummary) => Promise<void>; publish: () => Promise<void>; preferredSources: () => string[];
}
type Section = 'overview' | 'features' | 'spells' | 'review';
type RichEditor = ReturnType<typeof richText>;
type BlockEditor = ReturnType<typeof contentBlocks>;
interface FeatureView { card: HTMLDetailsElement; name: HTMLInputElement; level: HTMLInputElement; description: HTMLElement; blocksRoot: HTMLElement; editor: RichEditor; blocks: BlockEditor; key: string; }
interface GrantView { card: HTMLElement; level: HTMLInputElement; picker: ReturnType<typeof spellPicker>; key: string; }
interface Issue { message: string; section: Section; target: HTMLElement; feature?: SubclassFeatureDraft; }
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const DRAFT_KEY = 'tomeforge-homebrew-draft';
const templates = ['General feature', 'Bonus proficiencies', 'Spell grants', 'Limited-use ability', 'Action or bonus action', 'Reaction', 'Damage scaling', 'Progression table', 'Creature companion', 'Passive benefit'];
const behaviorNames = { custom: 'Custom / as described', prepared: 'Always prepared', known: 'Automatically known', 'prepared-free': 'Prepared without counting against the limit', 'known-free': 'Known without counting against the limit', available: 'Added to the available spell list' };
export function setupHomebrew(host: Host) {
  const dialog = $<HTMLDialogElement>('homebrew-dialog');
  let options: AuthoringOptions, draft: SubclassDraft, currentRecord: RecordSummary | undefined;
  let library: RecordSummary[] = [], section: Section = 'overview', dirty = false, busy = false, submitted = false;
  let recovery: SubclassDraft | undefined, initialized = false, previewDirty = true;
  let previewTimer: ReturnType<typeof setTimeout> | undefined, previewDispose: (() => void) | undefined;
  let overviewEditor: RichEditor | undefined, expandedPicker: ReturnType<typeof spellPicker> | undefined;
  let undoTimer: ReturnType<typeof setTimeout> | undefined, undo: (() => void) | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  const touched = new Set<HTMLElement>();
  const featureViews = new Map<SubclassFeatureDraft, FeatureView>();
  const grantViews = new Map<SubclassGrantDraft, GrantView>();
  const groups = new Map<number, HTMLDetailsElement>();
  const panelScroll = new Map<Section, number>();
  let nextKey = 0, mounting = false;
  const lookup = (id: string) => options.references.find(entry => entry.id === id)?.name ?? id;
  const parent = () => options.classes.find(entry => entry.id === draft.parentClassId);
  const recommended = () => parent()?.featureLevels?.length ? parent()!.featureLevels : featureProgressions[parent()?.name ?? ''] ?? [];
  const validLevel = (level: number | null) => level !== null && Number.isInteger(level) && level >= 1 && level <= 20;
  const readLocal = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
  const removeLocal = (key: string) => { try { localStorage.removeItem(key); } catch { /* Library saving remains available. */ } };
  function toast(message: string, undoable = false) {
    if (!undoable) clearUndo();
    clearTimeout(toastTimer); const holder = $('homebrew-toast'); holder.querySelector('span')!.textContent = message;
    holder.hidden = false; $('homebrew-undo').hidden = !undo; enter(holder, 150);
    if (!undo) toastTimer = setTimeout(() => holder.hidden = true, 6000);
  }
  function clearUndo() { clearTimeout(undoTimer); undo = undefined; $('homebrew-undo').hidden = true; $('homebrew-toast').hidden = true; }
  const actions: EditorActions = {
    beforeChange: clearUndo,
    deleted: (message, restore) => { clearUndo(); undo = restore; toast(message, true); undoTimer = setTimeout(clearUndo, 8000); },
  };
  function status(message?: string) {
    if (message !== undefined) $('homebrew-status').textContent = message;
    const blocked = busy || !!recovery;
    for (const id of ['homebrew-save', 'homebrew-add-book', 'homebrew-publish', 'homebrew-new', 'homebrew-duplicate', 'homebrew-library', 'homebrew-preview']) $<HTMLButtonElement | HTMLSelectElement>(id).disabled = blocked;
    $('homebrew-editor-view').inert = blocked; $('homebrew-save').setAttribute('aria-busy', String(busy));
  }
  function changed() {
    dirty = true; previewDirty = true;
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); status('Draft kept in this browser · not yet saved to library'); }
    catch { status('Unsaved changes · browser draft storage is unavailable'); }
    $('homebrew-heading').textContent = draft.name.trim() || 'New subclass'; feedback(); schedulePreview();
  }
  function preferred(entries: AuthoringOptions['classes']) {
    const priorities = host.preferredSources();
    const rank = (entry: RecordSummary) => { const code = entry.source === 'PHB-2014' ? 'PHB' : entry.source === 'SRD 5.1' ? 'SRD51' : entry.source; const index = priorities.indexOf(code); return index < 0 ? 999 : index; };
    return [...entries].sort((a, b) => rank(a) - rank(b))[0];
  }
  function blank(): SubclassDraft {
    const initial = preferred(options.classes.filter(entry => entry.name === 'Druid')) ?? options.classes[0];
    const level = initial?.selectionLevel ?? initial?.featureLevels[0] ?? 1;
    return { revision: 0, name: '', author: readLocal('tomeforge-homebrew-author') ?? '', parentClassId: initial?.id ?? '', selectionLevel: level, description: '', tags: [], features: [{ name: '', level, description: '' }], spellGrants: [], expandedSpellList: [] };
  }
  function field(id: string, label: string, value: unknown, type = 'text', max?: number) {
    return `<label class="field"><span>${label}</span><input id="${id}" type="${type}" value="${esc(value)}" ${max ? `maxlength="${max}"` : ''}></label>`;
  }
  function tracked(element: HTMLElement) {
    element.addEventListener('focusout', event => { if (!element.contains(event.relatedTarget as Node | null)) { touched.add(element); feedback(); } });
  }
  function libraryChoices() {
    const select = $<HTMLSelectElement>('homebrew-library');
    select.innerHTML = '<option value="">Choose a saved subclass…</option>' + library.map(entry => `<option value="${entry.id}">${esc(entry.name)}</option>`).join(''); select.value = draft.id ?? '';
  }
  function cleanup() {
    clearTimeout(previewTimer); overviewEditor?.destroy(); overviewEditor = undefined;
    expandedPicker?.destroy(); expandedPicker = undefined;
    featureViews.forEach(view => { view.editor.destroy(); view.blocks.destroy(); }); featureViews.clear();
    grantViews.forEach(view => view.picker.destroy()); grantViews.clear(); groups.clear(); touched.clear(); panelScroll.clear();
  }
  function mountDocument(initialFeature?: SubclassFeatureDraft) {
    mounting = true; cleanup(); submitted = false; section = 'overview'; showLivePreview();
    const classNames = [...new Set(options.classes.map(entry => entry.name))];
    $('homebrew-editor-view').innerHTML = `
      <section data-editor-section="overview" aria-labelledby="hb-overview-heading">
        <div class="section-intro"><p class="eyebrow">START WITH THE STORY</p><h3 id="hb-overview-heading">Subclass overview</h3><p>Give your subclass an identity. You can refine every detail as you go.</p></div>
        <div class="homebrew-basics">${field('hb-name', 'Subclass name', draft.name, 'text', 200)}
          <label class="field"><span>Parent class</span><select id="hb-parent"><option value="" ${!parent() ? 'selected' : ''} disabled>Choose a class…</option>${classNames.map(name => `<option value="${esc(name)}" ${name === parent()?.name ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select></label>
          ${field('hb-author', 'Author', draft.author, 'text', 200)}</div>
        <label class="field"><span id="hb-lore-label">Description and lore</span></label><div id="hb-description" class="rich-text" data-label="Description and lore"></div>
        <details class="optional-details" id="hb-additional"><summary>Additional details <small>Source, artwork, tags, and selection level</small></summary><div class="optional-body">
          ${field('hb-collection', 'Homebrew collection', draft.collection ?? '', 'text', 200)}
          ${field('hb-tags', 'Tags', draft.tags.join(', '), 'text', 1000)}<p class="help">Separate tags with commas, for example: woodland, guardian.</p>
          <div class="homebrew-basics"><label class="field"><span>Class source</span><select id="hb-source"></select></label>${field('hb-selection', 'Subclass selection level', draft.selectionLevel, 'number')}</div>
          <p class="help">The class sets a recommended selection level. Override it for your own design.</p>
          <label class="field"><span>Artwork (optional)</span><input id="hb-artwork" type="file" accept="image/png,image/jpeg,image/webp"></label><div id="hb-artwork-preview"></div>
        </div></details>
        <details class="optional-details"><summary>Start from an existing subclass</summary><div class="optional-body"><p class="help">Create an editable copy with its original source and licensing information.</p><label class="field"><span>Subclass template</span><select id="hb-template"><option value="">Choose a subclass…</option>${options.templates.map(entry => `<option value="${entry.id}">${esc(entry.name)} · ${esc(entry.source)}</option>`).join('')}</select></label><button id="hb-use-template">Use this template</button></div></details>
        <div class="section-next"><button data-go="features">Continue to features →</button></div>
      </section>
      <section data-editor-section="features" aria-labelledby="hb-features-heading" hidden>
        <div class="section-intro"><p class="eyebrow">BRING THE DESIGN TO LIFE</p><h3 id="hb-features-heading">Subclass features</h3><p id="hb-progression-help"></p></div>
        <div id="hb-features"></div><button id="hb-add-feature">+ Add feature</button><div class="section-next"><button data-go="spells">Continue to spells →</button></div>
      </section>
      <section data-editor-section="spells" aria-labelledby="hb-spells-heading" hidden>
        <div class="section-intro"><p class="eyebrow">OPTIONAL MAGIC</p><h3 id="hb-spells-heading">Subclass spells</h3><p>Choose spells your subclass grants and when they become available. Skip this section if your subclass does not grant spells.</p></div>
        <div id="hb-grants"></div><button id="hb-add-grant">+ Add spell group</button>
        <details class="optional-details"><summary>Additional spells on the class list</summary><div class="optional-body"><p class="help">These spells become available choices. They are not automatically learned or prepared.</p><div id="hb-expanded-spells"></div></div></details>
        <div class="section-next"><button data-go="review">Review subclass →</button></div>
      </section>
      <section data-editor-section="review" aria-labelledby="hb-review-heading" hidden>
        <div class="section-intro"><p class="eyebrow">READY FOR YOUR LIBRARY</p><h3 id="hb-review-heading">Review your subclass</h3><p>Required fixes are separate from optional suggestions. Unusual homebrew mechanics are welcome.</p></div>
        <div id="hb-validation"></div><div class="review-publish"><h4>Take it to the table</h4><p>Save to your library, add it to your current handbook, then generate a printable PDF.</p><button id="hb-review-publish">Preview handbook &amp; PDF</button><p class="help">Includes the other sections already in your current handbook.</p></div>
      </section>`;
    for (const [id, key] of [['hb-name', 'name'], ['hb-author', 'author'], ['hb-collection', 'collection']] as const) {
      const input = $<HTMLInputElement>(id); input.oninput = () => { draft[key] = input.value; changed(); }; tracked(input);
    }
    $<HTMLSelectElement>('hb-parent').onchange = () => {
      clearUndo(); const selected = preferred(options.classes.filter(entry => entry.name === $<HTMLSelectElement>('hb-parent').value));
      if (selected) { draft.parentClassId = selected.id; draft.selectionLevel = selected.selectionLevel ?? selected.featureLevels[0] ?? 1; $<HTMLInputElement>('hb-selection').value = String(draft.selectionLevel); }
      sourceChoices(); reconcileFeatures(); changed();
    };
    tracked($('hb-parent')); tracked($('hb-selection'));
    $<HTMLSelectElement>('hb-source').onchange = () => { draft.parentClassId = $<HTMLSelectElement>('hb-source').value; reconcileFeatures(); changed(); };
    $<HTMLInputElement>('hb-selection').oninput = event => { draft.selectionLevel = Number((event.target as HTMLInputElement).value); changed(); };
    $<HTMLInputElement>('hb-selection').min = '1'; $<HTMLInputElement>('hb-selection').max = '20';
    $<HTMLInputElement>('hb-tags').oninput = event => { draft.tags = [...new Set((event.target as HTMLInputElement).value.split(',').map(tag => tag.trim()).filter(Boolean))]; changed(); };
    overviewEditor = richText($('hb-description'), draft.description, value => { draft.description = value; changed(); }, options.references); tracked($('hb-description'));
    $<HTMLInputElement>('hb-artwork').onchange = () => {
      const file = $<HTMLInputElement>('hb-artwork').files?.[0]; if (!file) return;
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 1200000) { toast('Choose a PNG, JPEG, or WebP smaller than 1.2 MB.'); return; }
      const documentAtStart = draft; const reader = new FileReader();
      reader.onload = () => { if (draft !== documentAtStart) return; draft.artwork = String(reader.result); artwork(); changed(); };
      reader.onerror = () => toast('Could not read that image. Choose another file.'); reader.readAsDataURL(file);
    };
    $('hb-use-template').onclick = () => void useTemplate();
    $('hb-add-feature').onclick = () => addFeature(recommended().find(level => !draft.features.some(feature => feature.level === level)) ?? draft.selectionLevel);
    $('hb-add-grant').onclick = () => addGrant(); $('hb-review-publish').onclick = () => void addToHandbook(true);
    $('homebrew-editor-view').querySelectorAll<HTMLElement>('[data-go]').forEach(button => button.onclick = () => selectSection(button.dataset.go as Section, true));
    $('homebrew-editor-view').querySelectorAll<HTMLDetailsElement>('.optional-details').forEach(details => disclosure(details));
    sourceChoices(); artwork(); reconcileFeatures(); reconcileGrants();
    expandedPicker = spellPicker($('hb-expanded-spells'), options.spells, () => draft.expandedSpellList, ids => { draft.expandedSpellList = ids; changed(); });
    if (initialFeature) setExpanded(featureViews.get(initialFeature)!.card, true);
    mounting = false; libraryChoices(); selectSection('overview'); previewDirty = true; schedulePreview(); feedback();
    $('homebrew-heading').textContent = draft.name.trim() || 'New subclass';
    status(dirty ? 'Draft kept in this browser · not yet saved to library' : draft.id ? 'Saved to library' : 'Start with a name and parent class.');
  }
  function sourceChoices() {
    const name = parent()?.name;
    $<HTMLSelectElement>('hb-source').innerHTML = options.classes.filter(entry => entry.name === name).map(entry => `<option value="${entry.id}" ${entry.id === draft.parentClassId ? 'selected' : ''}>${esc(entry.source)}</option>`).join('');
  }
  function artwork() {
    const holder = $('hb-artwork-preview'); holder.replaceChildren(); if (!draft.artwork) return;
    const image = document.createElement('img'); image.src = draft.artwork; image.alt = 'Subclass artwork';
    const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Remove artwork';
    remove.onclick = () => { const previous = draft.artwork; clearUndo(); draft.artwork = ''; artwork(); changed(); actions.deleted('Artwork removed', () => { draft.artwork = previous; artwork(); changed(); }); };
    holder.append(image, remove);
  }
  function selectSection(next: Section, focus = false) {
    if (draft && section !== next) panelScroll.set(section, $('homebrew-main').scrollTop);
    const previous = section; section = next;
    $('homebrew-editor-view').querySelectorAll<HTMLElement>('[data-editor-section]').forEach(panel => panel.hidden = panel.dataset.editorSection !== next);
    $('hb-navigation').querySelectorAll<HTMLElement>('[data-section]').forEach(button => { if (button.dataset.section === next) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current'); });
    $('hb-feature-outline').hidden = next !== 'features'; $('homebrew-shell').dataset.view = 'editor'; updateViewButtons();
    $('homebrew-main').scrollTop = panelScroll.get(next) ?? 0;
    const panel = $('homebrew-editor-view').querySelector<HTMLElement>(`[data-editor-section="${next}"]`)!;
    if (previous !== next) enter(panel);
    if (focus) { const heading = panel.querySelector<HTMLElement>('h3')!; heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
    feedback();
  }
  function activateFeature(feature: SubclassFeatureDraft, focusName = false) {
    selectSection('features'); const view = featureViews.get(feature); if (!view) return;
    const group = view.card.parentElement; if (group instanceof HTMLDetailsElement) setExpanded(group, true); setExpanded(view.card, true);
    view.card.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'instant' : 'smooth' });
    if (focusName) view.name.focus({ preventScroll: true }); else view.card.querySelector<HTMLElement>('summary')!.focus({ preventScroll: true });
  }
  function createFeature(feature: SubclassFeatureDraft): FeatureView {
    const key = `feature-${++nextKey}`, card = document.createElement('details'); card.className = 'homebrew-feature'; card.id = `hb-${key}`;
    card.innerHTML = `<summary><span class="feature-summary-name">${esc(feature.name || 'Untitled feature')}</span><span class="feature-summary-level">Level ${feature.level ?? '—'}</span></summary>
      <div class="feature-body"><div class="feature-actions"><span class="help">Your rules, in your own words.</span><details class="hb-menu"><summary aria-label="Feature actions">More</summary><div class="menu-panel">
        <button data-action="up">Move up within level</button><button data-action="down">Move down within level</button><button data-action="duplicate">Duplicate feature</button><button data-action="template">Use a starter template</button><button data-action="delete" class="destructive">Delete feature</button>
      </div></details></div><div class="homebrew-feature-fields">
      <label class="field"><span>Feature name</span><input data-name value="${esc(feature.name)}" maxlength="200"></label>
      <label class="field"><span>Class level</span><input data-level type="number" min="1" max="20" value="${feature.level ?? ''}"></label></div>
      <div class="rich-text" data-description data-label="Feature description"></div><div data-blocks></div>
      <div class="template-panel" hidden><label class="field"><span>Choose a starter template</span><select aria-label="Feature template"><option value="">Choose a template…</option>${templates.map(name => `<option>${name}</option>`).join('')}</select></label><p class="help">Adds editable prompts. Choose the mechanics yourself.</p><button data-apply>Insert starter fields</button><button data-template-close>Cancel</button></div></div>`;
    const name = card.querySelector<HTMLInputElement>('[data-name]')!, level = card.querySelector<HTMLInputElement>('[data-level]')!, description = card.querySelector<HTMLElement>('[data-description]')!, blocksRoot = card.querySelector<HTMLElement>('[data-blocks]')!;
    name.oninput = () => { feature.name = name.value; card.querySelector('.feature-summary-name')!.textContent = name.value || 'Untitled feature'; updateOutlineNames(); changed(); };
    level.oninput = () => { feature.level = level.value ? Number(level.value) : null; card.querySelector('.feature-summary-level')!.textContent = `Level ${feature.level ?? '—'}`; changed(); };
    level.onchange = () => { clearUndo(); draft.features.sort((a, b) => (a.level ?? 99) - (b.level ?? 99)); reconcileFeatures(); changed(); };
    tracked(name); tracked(level); tracked(description); tracked(blocksRoot);
    const editor = richText(description, feature.description, value => { feature.description = value; changed(); }, options.references);
    feature.blocks ??= [];
    const blocks = contentBlocks(blocksRoot, feature.blocks, draft, options.references, changed, actions);
    card.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(button => button.onclick = () => {
      closeMenus(card); const action = button.dataset.action;
      if (action === 'delete') {
        const index = draft.features.indexOf(feature); clearUndo(); draft.features.splice(index, 1); reconcileFeatures(); changed();
        actions.deleted('Feature removed', () => { draft.features.splice(index, 0, feature); reconcileFeatures(); changed(); activateFeature(feature); }); $('hb-add-feature').focus();
      }
      if (action === 'duplicate') {
        clearUndo(); const copy = structuredClone(feature); delete copy.id; copy.name = `${copy.name || 'Feature'} (copy)`;
        draft.features.splice(draft.features.indexOf(feature) + 1, 0, copy); reconcileFeatures(); changed(); activateFeature(copy, true);
      }
      if (action === 'up' || action === 'down') {
        clearUndo(); const peers = draft.features.filter(entry => entry.level === feature.level); const peer = peers[peers.indexOf(feature) + (action === 'up' ? -1 : 1)];
        if (peer) { const i = draft.features.indexOf(feature), j = draft.features.indexOf(peer); [draft.features[i], draft.features[j]] = [draft.features[j]!, draft.features[i]!]; reconcileFeatures(); changed(); card.querySelector<HTMLElement>(':scope > summary')!.focus({ preventScroll: true }); }
      }
      if (action === 'template') { const panel = card.querySelector<HTMLElement>('.template-panel')!; panel.hidden = false; enter(panel); panel.querySelector('select')!.focus(); }
    });
    card.querySelector<HTMLButtonElement>('[data-template-close]')!.onclick = () => card.querySelector<HTMLElement>('.template-panel')!.hidden = true;
    card.querySelector<HTMLButtonElement>('[data-apply]')!.onclick = () => {
      const select = card.querySelector<HTMLSelectElement>('.template-panel select')!; if (!select.value) { select.focus(); return; }
      clearUndo(); applyTemplate(feature, select.value); blocks.refresh(); card.querySelector<HTMLElement>('.template-panel')!.hidden = true; changed();
    };
    disclosure(card);
    return { card, name, level, description, blocksRoot, editor, blocks, key };
  }
  function reconcileFeatures() {
    const before = positions([...featureViews.values()].map(view => view.card));
    for (const [feature, view] of featureViews) if (!draft.features.includes(feature)) { view.editor.destroy(); view.blocks.destroy(); view.card.remove(); featureViews.delete(feature); }
    const levels = [...new Set([...recommended(), ...draft.features.map(feature => feature.level ?? 0)])].sort((a, b) => a - b);
    for (const level of levels) {
      let group = groups.get(level);
      if (!group) {
        group = document.createElement('details'); group.className = 'feature-level'; group.open = true;
        group.innerHTML = '<summary></summary><div class="level-empty"></div><div class="level-add"></div>';
        const add = document.createElement('button'); add.textContent = '+ Add feature'; add.onclick = () => addFeature(level || draft.selectionLevel);
        group.querySelector('.level-add')!.append(add); groups.set(level, group); disclosure(group);
      }
      group.querySelector('summary')!.innerHTML = `<span>Level ${level || 'unset'}</span>${recommended().includes(level) ? '<small>Recommended</small>' : '<small>Custom level</small>'}`;
      const features = draft.features.filter(feature => (feature.level ?? 0) === level);
      const empty = group.querySelector<HTMLElement>('.level-empty')!; empty.hidden = features.length > 0; empty.innerHTML = '<p>No feature here yet. Add one when you are ready.</p>';
      const anchor = group.querySelector('.level-add')!;
      for (const feature of features) {
        let view = featureViews.get(feature);
        if (!view) { view = createFeature(feature); featureViews.set(feature, view); group.insertBefore(view.card, anchor); enter(view.card, 200); }
        else if (view.card.parentElement !== group) group.insertBefore(view.card, anchor);
        const index = features.indexOf(feature);
        view.card.querySelector<HTMLButtonElement>('[data-action="up"]')!.disabled = index === 0;
        view.card.querySelector<HTMLButtonElement>('[data-action="down"]')!.disabled = index === features.length - 1;
      }
      // Only move out-of-order nodes. Editor instances and their history remain intact.
      let expected: Element | null = empty.nextElementSibling;
      for (const feature of features) { const card = featureViews.get(feature)!.card; if (expected !== card) group.insertBefore(card, expected); expected = card.nextElementSibling; }
      const holder = $('hb-features'); const groupIndex = levels.indexOf(level); if (holder.children[groupIndex] !== group) holder.insertBefore(group, holder.children[groupIndex] ?? null);
    }
    for (const [level, group] of groups) if (!levels.includes(level)) { group.remove(); groups.delete(level); }
    $('hb-progression-help').textContent = `${parent()?.name ?? 'Your class'} suggests levels ${recommended().join(', ') || 'of your choice'}. Add multiple features at a level or choose a custom level.`;
    $('hb-feature-count').textContent = String(draft.features.length); renderOutline(); settle(before);
  }
  function renderOutline() {
    const outline = $('hb-feature-outline'); outline.replaceChildren();
    for (const feature of [...draft.features].sort((a, b) => (a.level ?? 99) - (b.level ?? 99))) {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.featureKey = featureViews.get(feature)!.key;
      button.innerHTML = `<span>${feature.level ?? '—'}</span><span class="outline-name">${esc(feature.name || 'Untitled feature')}</span>`;
      button.onclick = () => activateFeature(feature); outline.append(button);
    }
  }
  function updateOutlineNames() {
    for (const [feature, view] of featureViews) { const label = $('hb-feature-outline').querySelector<HTMLElement>(`[data-feature-key="${view.key}"] .outline-name`); if (label) label.textContent = feature.name || 'Untitled feature'; }
  }
  function addFeature(level: number) {
    clearUndo(); const feature: SubclassFeatureDraft = { name: '', level, description: '', blocks: [] };
    draft.features.push(feature); draft.features.sort((a, b) => (a.level ?? 99) - (b.level ?? 99)); reconcileFeatures(); changed(); activateFeature(feature, true);
  }
  function applyTemplate(feature: SubclassFeatureDraft, name: string) {
    const blocks = feature.blocks ?? (feature.blocks = []);
    if (name === 'Spell grants') { const grant: SubclassGrantDraft = { level: feature.level, spellIds: [], alwaysPrepared: false, condition: '' }; draft.spellGrants.push(grant); blocks.push({ type: 'spells', grantIndex: draft.spellGrants.length - 1 }); reconcileGrants(); }
    else if (name === 'Progression table' || name === 'Damage scaling') blocks.push({ type: 'table', headers: ['Class level', name === 'Damage scaling' ? 'Damage' : 'Benefit'], rows: [[String(feature.level ?? ''), '']], align: ['left', 'left'] });
    else { const fields: Record<string, string> = { 'Limited-use ability': 'Uses: \nRecharge: \nDuration: ', 'Action or bonus action': 'Activation: \nRange: \nDuration: ', Reaction: 'Trigger: \nEffect: ', 'Bonus proficiencies': 'Proficiencies: ', 'Creature companion': 'Creature: \nCommands: ', 'Passive benefit': 'Benefit: ' }; blocks.push({ type: 'paragraph', text: fields[name] ?? 'Effect: ' }); }
  }
  function addGrant() {
    clearUndo(); const grant: SubclassGrantDraft = { level: draft.selectionLevel, spellIds: [], alwaysPrepared: false, condition: '', behavior: 'custom' };
    draft.spellGrants.push(grant); reconcileGrants(); changed(); selectSection('spells'); grantViews.get(grant)!.card.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
  }
  function createGrant(grant: SubclassGrantDraft): GrantView {
    const key = `grant-${++nextKey}`, card = document.createElement('section'); card.className = 'homebrew-grant';
    card.innerHTML = `<div class="section-heading"><h4>Spell group</h4><details class="hb-menu"><summary aria-label="Spell group actions">More</summary><div class="menu-panel"><button data-delete-grant class="destructive">Remove spell group</button></div></details></div>
      <div class="homebrew-basics"><label class="field"><span>Available at class level</span><input data-level type="number" min="1" max="20" value="${grant.level ?? ''}"></label><label class="field"><span>How these spells are granted</span><select data-behavior>${Object.entries(behaviorNames).map(([value, label]) => `<option value="${value}" ${value === (grant.behavior ?? (grant.alwaysPrepared ? 'prepared' : 'custom')) ? 'selected' : ''}>${label}</option>`).join('')}</select></label></div>
      <label class="field"><span>Additional conditions or custom rules (optional)</span><input data-condition value="${esc(grant.condition)}" maxlength="1000" placeholder="Describe any exceptions in your own words"></label><div data-picker></div>`;
    const level = card.querySelector<HTMLInputElement>('[data-level]')!; tracked(level);
    level.oninput = () => { grant.level = level.value ? Number(level.value) : null; changed(); refreshBlockChoices(); };
    card.querySelector<HTMLSelectElement>('[data-behavior]')!.onchange = event => { grant.behavior = (event.target as HTMLSelectElement).value as SubclassGrantDraft['behavior']; grant.alwaysPrepared = grant.behavior!.startsWith('prepared'); changed(); };
    card.querySelector<HTMLInputElement>('[data-condition]')!.oninput = event => { grant.condition = (event.target as HTMLInputElement).value; changed(); };
    const picker = spellPicker(card.querySelector<HTMLElement>('[data-picker]')!, options.spells, () => grant.spellIds, ids => { grant.spellIds = ids; changed(); refreshBlockChoices(); }); tracked(card.querySelector<HTMLElement>('[data-picker]')!);
    card.querySelector<HTMLButtonElement>('[data-delete-grant]')!.onclick = () => {
      closeMenus(card); const index = draft.spellGrants.indexOf(grant);
      const linked = draft.features.flatMap(feature => (feature.blocks ?? []).filter(block => block.type === 'spells' && block.grantIndex === index));
      if (linked.length && !confirm(`Remove this spell group and its ${linked.length} linked spell ${linked.length === 1 ? 'table' : 'tables'}? You can undo this.`)) return;
      clearUndo(); const previousBlocks = draft.features.map(feature => ({ feature, blocks: [...(feature.blocks ?? [])] }));
      const indices = new Map<Extract<ContentBlock, { type: 'spells' }>, number>();
      for (const feature of draft.features) for (const block of feature.blocks ?? []) if (block.type === 'spells') indices.set(block, block.grantIndex);
      draft.spellGrants.splice(index, 1);
      for (const feature of draft.features) {
        const blocks = feature.blocks ?? [];
        for (let i = blocks.length - 1; i >= 0; i--) { const block = blocks[i]!; if (block.type !== 'spells') continue; if (block.grantIndex === index) blocks.splice(i, 1); else if (block.grantIndex > index) block.grantIndex--; }
      }
      reconcileGrants(); refreshBlockChoices(); changed(); $('hb-add-grant').focus();
      actions.deleted('Spell group removed', () => {
        draft.spellGrants.splice(index, 0, grant);
        for (const previous of previousBlocks) previous.feature.blocks!.splice(0, previous.feature.blocks!.length, ...previous.blocks);
        indices.forEach((value, block) => block.grantIndex = value); reconcileGrants(); refreshBlockChoices(); changed();
      });
    };
    return { card, level, picker, key };
  }
  function reconcileGrants() {
    for (const [grant, view] of grantViews) if (!draft.spellGrants.includes(grant)) { view.picker.destroy(); view.card.remove(); grantViews.delete(grant); }
    draft.spellGrants.forEach((grant, index) => {
      let view = grantViews.get(grant); if (!view) { view = createGrant(grant); grantViews.set(grant, view); enter(view.card, 200); }
      view.card.querySelector('h4')!.textContent = `Spell group ${index + 1}`;
      const holder = $('hb-grants'); if (holder.children[index] !== view.card) holder.insertBefore(view.card, holder.children[index] ?? null);
    });
    $('hb-spell-count').textContent = String(draft.spellGrants.length); refreshBlockChoices();
    const holder = $('hb-grants'); holder.querySelector('.spell-empty')?.remove();
    if (!draft.spellGrants.length) { const empty = document.createElement('p'); empty.className = 'empty-hint spell-empty'; empty.textContent = 'No spell groups yet. Add one below, or continue straight to Review.'; holder.append(empty); }
  }
  function refreshBlockChoices() { featureViews.forEach(view => view.blocks.refresh()); }
  function issues(): Issue[] {
    const found: Issue[] = []; const add = (message: string, target: HTMLElement, at: Section, feature?: SubclassFeatureDraft) => found.push({ message, target, section: at, feature });
    if (!draft.name.trim()) add('Enter a subclass name.', $('hb-name'), 'overview');
    if (!options.classes.some(entry => entry.id === draft.parentClassId)) add('Choose a parent class.', $('hb-parent'), 'overview');
    if (!draft.author.trim()) add('Enter an author.', $('hb-author'), 'overview');
    if (!validLevel(draft.selectionLevel)) add('Choose a selection level between 1 and 20.', $('hb-selection'), 'overview');
    if (!draft.features.length) add('Add at least one feature.', $('hb-add-feature'), 'features');
    const available = new Set(options.references.map(entry => entry.id));
    if (inlineReferenceIds(draft.description).some(id => !available.has(id))) add('Replace or remove the unavailable inline reference.', $('hb-description'), 'overview');
    for (const feature of draft.features) {
      const view = featureViews.get(feature)!;
      if (!feature.name.trim()) add('Give this feature a name.', view.name, 'features', feature);
      if (!feature.description.trim() && !feature.blocks?.length) add('Describe what this feature does.', view.description, 'features', feature);
      if (!validLevel(feature.level)) add('Choose a class level between 1 and 20.', view.level, 'features', feature);
      if (inlineReferenceIds(feature.description).some(id => !available.has(id))) add('Replace or remove the unavailable inline reference.', view.description, 'features', feature);
      for (const [blockIndex, block] of (feature.blocks ?? []).entries()) {
        if ('text' in block && inlineReferenceIds(block.text).some(id => !available.has(id))) add('Replace or remove the unavailable reference in this content block.', view.blocksRoot, 'features', feature);
        if (block.type === 'reference' && !available.has(block.targetId)) add('Choose a library entry for this reference.', view.blocksRoot.querySelector<HTMLElement>(`[data-block-index="${blockIndex}"] [aria-label="Content reference"]`) ?? view.blocksRoot, 'features', feature);
        if (block.type === 'spells' && !draft.spellGrants[block.grantIndex]) add('Choose an available spell group for this table.', view.blocksRoot.querySelector<HTMLElement>(`[data-block-index="${blockIndex}"] select`) ?? view.blocksRoot, 'features', feature);
      }
    }
    for (const grant of draft.spellGrants) {
      const view = grantViews.get(grant)!;
      if (!validLevel(grant.level)) add('Choose a class level between 1 and 20 for this spell group.', view.level, 'spells');
      if (!grant.spellIds.length) add('Choose at least one spell for this group.', view.card.querySelector<HTMLElement>('[data-picker]')!, 'spells');
      if (grant.spellIds.some(id => !options.spells.some(spell => spell.id === id))) add('Remove or replace the unavailable spell.', view.card.querySelector<HTMLElement>('[data-picker]')!, 'spells');
    }
    if (draft.expandedSpellList.some(id => !options.spells.some(spell => spell.id === id))) add('Remove or replace the unavailable class-list spell.', $('hb-expanded-spells'), 'spells');
    return found;
  }
  function focusIssue(issue: Issue) {
    selectSection(issue.section); if (issue.feature) activateFeature(issue.feature);
    let ancestor: HTMLElement | null = issue.target.parentElement;
    while (ancestor && ancestor !== $('homebrew-editor-view')) { if (ancestor instanceof HTMLDetailsElement) setExpanded(ancestor, true); ancestor = ancestor.parentElement; }
    const target = issue.target.matches('input,select,button,textarea,[contenteditable="true"]') ? issue.target : issue.target.querySelector<HTMLElement>('[contenteditable="true"],input,select,button,textarea');
    (target ?? issue.target).focus({ preventScroll: true }); issue.target.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'instant' : 'smooth' });
  }
  function feedback() {
    if (!draft || mounting || !$('hb-validation')) return;
    const errors = issues(); const report = diagnostics(draft, recommended(), new Set(options.references.map(entry => entry.id)));
    $('homebrew-editor-view').querySelectorAll('.field-error').forEach(element => element.remove());
    $('homebrew-editor-view').querySelectorAll('[aria-invalid]').forEach(element => { element.removeAttribute('aria-invalid'); element.removeAttribute('aria-errormessage'); });
    for (const issue of errors) if (submitted || touched.has(issue.target) || [...touched].some(element => element.contains(issue.target))) {
      const error = document.createElement('p'); error.className = 'field-error'; error.id = `hb-error-${++nextKey}`; error.textContent = issue.message;
      const holder = issue.target.closest('.field') ?? issue.target; holder.insertAdjacentElement('afterend', error);
      issue.target.setAttribute('aria-invalid', 'true'); issue.target.setAttribute('aria-errormessage', error.id);
    }
    const holder = $('hb-validation'); holder.replaceChildren();
    const required = document.createElement('section'); required.className = errors.length ? 'review-required' : 'review-ready';
    required.innerHTML = `<h4>${errors.length ? `${errors.length} ${errors.length === 1 ? 'detail needs' : 'details need'} your attention` : 'Ready to save'}</h4>${errors.length ? '' : '<p>Your required details are complete. You can save and add this subclass to a handbook.</p>'}`;
    errors.forEach(issue => { const button = document.createElement('button'); button.type = 'button'; button.textContent = issue.message + ' →'; button.onclick = () => { submitted = true; feedback(); focusIssue(issue); }; required.append(button); }); holder.append(required);
    const suggestions = document.createElement('details'); suggestions.className = 'optional-details'; suggestions.innerHTML = `<summary>Optional suggestions <small>${report.warnings.length}</small></summary><div class="optional-body">${report.warnings.map(message => `<p>${esc(message)}</p>`).join('') || '<p>No additional suggestions.</p>'}</div>`; holder.append(suggestions);
    $('hb-review-count').textContent = (submitted || section === 'review') && errors.length ? String(errors.length) : '';
    $('hb-generated').textContent = generatedMarkdown(draft, lookup);
  }
  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      if (!previewDirty || $('hb-live-preview').hidden || !dialog.open) return;
      previewDispose?.(); previewDispose = undefined;
      const root = $('hb-live-body'); const scroll = $('hb-live-preview').scrollTop; root.replaceChildren();
      if (!draft.name.trim() && !draft.description.trim() && !draft.features.some(feature => feature.name || feature.description)) root.innerHTML = '<div class="preview-empty"><span aria-hidden="true">✧</span><h4>Your subclass takes shape here</h4><p>Add a name, write its story, and bring its features to life.</p></div>';
      else previewDispose = markdownPreview(root, generatedMarkdown({ ...draft, name: draft.name || 'Untitled subclass', features: draft.features.filter(feature => feature.name || feature.description || feature.blocks?.length) }, lookup));
      $('hb-live-preview').scrollTop = scroll; previewDirty = false;
    }, 180);
  }
  function validAction() {
    submitted = true; feedback(); const errors = issues();
    if (errors.length) { status(`Finish ${errors.length} required ${errors.length === 1 ? 'detail' : 'details'} before saving.`); focusIssue(errors[0]!); return false; }
    return true;
  }
  async function save(): Promise<boolean> {
    if (busy || recovery || !validAction()) return false;
    clearUndo(); busy = true; closeMenus(dialog); status('Saving to your library…');
    try {
      const result = await host.api<{ draft: SavedSubclassDraft; record: RecordSummary; catalogVersion: number }>(draft.id ? `/api/homebrew/subclasses/${draft.id}` : '/api/homebrew/subclasses', draft, draft.id ? 'PUT' : 'POST');
      // Adopt identities without replacing live objects or clearing their editor history.
      draft.id = result.draft.id; draft.revision = result.draft.revision;
      result.draft.features.forEach((feature, index) => { if (draft.features[index]) draft.features[index]!.id = feature.id; });
      currentRecord = result.record; dirty = false; removeLocal(DRAFT_KEY);
      try { localStorage.setItem('tomeforge-homebrew-author', draft.author); } catch { /* Optional convenience. */ }
      library = [...library.filter(entry => entry.id !== result.record.id), result.record].sort((a, b) => a.name.localeCompare(b.name)); libraryChoices();
      try { await host.saved(result.catalogVersion); } catch { toast('Subclass saved. Reopen the handbook to refresh its library.'); }
      status('Saved to library'); $('homebrew-save').classList.remove('just-saved'); void $('homebrew-save').offsetWidth; $('homebrew-save').classList.add('just-saved');
      return true;
    } catch (error) { status('Could not save · your changes are still here'); toast((error as Error).message); return false; }
    finally { busy = false; status(); }
  }
  async function addToHandbook(publish = false) {
    if (busy || recovery || !validAction()) return;
    if ((dirty || !draft.id) && !await save()) return;
    const record = currentRecord ?? library.find(entry => entry.id === draft.id); if (!record) return;
    busy = true; status(publish ? 'Adding to handbook and preparing publication…' : 'Adding to your handbook…');
    try { await host.add(record); dialog.close(); if (publish) await host.publish(); }
    catch (error) { if (dialog.open) toast((error as Error).message); else host.notice((error as Error).message); status('Saved to library · handbook action could not finish'); }
    finally { busy = false; status(); }
  }
  function discardCurrent() { return !dirty || confirm('Discard your unsaved changes and open another subclass?'); }
  async function openSaved(id: string) {
    if (!id || busy || recovery) return;
    if (!discardCurrent()) { libraryChoices(); return; }
    busy = true; status('Opening subclass…');
    try { const next = await host.api<SavedSubclassDraft>(`/api/homebrew/subclasses/${id}`); clearUndo(); draft = next; dirty = false; currentRecord = library.find(entry => entry.id === id); removeLocal(DRAFT_KEY); mountDocument(); }
    catch (error) { toast((error as Error).message); libraryChoices(); }
    finally { busy = false; status(); }
  }
  async function useTemplate() {
    const id = $<HTMLSelectElement>('hb-template').value;
    if (!id) { $<HTMLSelectElement>('hb-template').focus(); return; }
    if (busy || !discardCurrent()) return;
    busy = true; status('Preparing your editable copy…');
    try { const author = draft.author; const next = await host.api<SubclassDraft>(`/api/homebrew/templates/${id}`); clearUndo(); draft = next; draft.author = author; currentRecord = undefined; dirty = true; mountDocument(); changed(); }
    catch (error) { toast((error as Error).message); }
    finally { busy = false; status(); }
  }
  function updateViewButtons() {
    const preview = $('homebrew-shell').dataset.view === 'preview';
    $('homebrew-view-editor').setAttribute('aria-pressed', String(!preview)); $('homebrew-view-preview').setAttribute('aria-pressed', String(preview));
  }
  function showPreview() {
    $('hb-live-preview').hidden = false; $('homebrew-shell').classList.remove('preview-collapsed'); $('homebrew-shell').dataset.view = 'preview';
    $('homebrew-toggle-preview').textContent = 'Hide preview'; $('homebrew-toggle-preview').setAttribute('aria-pressed', 'true'); updateViewButtons(); schedulePreview();
  }
  async function printPreview() {
    if (busy || !validAction()) return;
    busy = true; status('Preparing print layout…');
    try {
      const result = await host.api<{ url: string }>('/api/homebrew/preview', draft);
      $<HTMLIFrameElement>('homebrew-preview-frame').src = result.url; $('homebrew-preview-view').hidden = false; $('hb-live-body').hidden = true;
      $('homebrew-edit-tab').hidden = false; $('homebrew-preview').hidden = true; $('hb-preview-title').textContent = 'Print layout'; showPreview(); status('Print layout includes your current unsaved edits.');
    } catch (error) { toast((error as Error).message); }
    finally { busy = false; status(); }
  }
  function showLivePreview() { $('homebrew-preview-view').hidden = true; $('hb-live-body').hidden = false; $('homebrew-edit-tab').hidden = true; $('homebrew-preview').hidden = false; $('hb-preview-title').textContent = 'Live preview'; schedulePreview(); }
  function recovered(value: unknown): value is SubclassDraft {
    const candidate = value as SubclassDraft;
    return !!candidate && typeof candidate.name === 'string' && typeof candidate.author === 'string' && typeof candidate.description === 'string' && typeof candidate.parentClassId === 'string' && Array.isArray(candidate.features) && candidate.features.every(feature => feature && typeof feature.name === 'string' && typeof feature.description === 'string' && (!feature.blocks || Array.isArray(feature.blocks))) && Array.isArray(candidate.spellGrants) && candidate.spellGrants.every(grant => grant && Array.isArray(grant.spellIds) && typeof grant.condition === 'string') && Array.isArray(candidate.tags) && Array.isArray(candidate.expandedSpellList);
  }
  async function open() {
    try {
      options = await host.api<AuthoringOptions>('/api/homebrew/options'); options.references ??= [...options.spells, ...options.templates, ...options.classes];
      for (const entry of options.classes) if (!entry.featureLevels?.length) entry.featureLevels = featureProgressions[entry.name] ?? [];
      library = await host.api<RecordSummary[]>('/api/homebrew/subclasses');
      if (!initialized) {
        const stored = readLocal(DRAFT_KEY); try { const value: unknown = stored ? JSON.parse(stored) : null; if (recovered(value)) recovery = value; } catch { /* Leave unreadable recovery data untouched. */ }
        draft = blank(); initialized = true; mountDocument(draft.features[0]);
      } else { libraryChoices(); feedback(); }
      $('homebrew-recovery').hidden = !recovery; $('homebrew-recovery-name').textContent = recovery?.name || 'Untitled subclass';
      status(); if (!dialog.open) dialog.showModal(); enter(dialog, 180); previewDirty = true; schedulePreview();
      if (recovery) $('homebrew-resume').focus(); else if (section === 'overview') $('hb-name').focus();
    } catch (error) { host.notice((error as Error).message); }
  }
  $('homebrew-open').onclick = () => void open();
  $('homebrew-close').onclick = () => { if (busy) return; if (!dirty || confirm('Close the editor? Your recovery draft will remain in this browser.')) dialog.close(); };
  dialog.addEventListener('cancel', event => { if (busy || (dirty && !confirm('Close the editor? Your recovery draft will remain in this browser.'))) event.preventDefault(); });
  dialog.addEventListener('close', () => { clearTimeout(previewTimer); clearUndo(); });
  $('homebrew-resume').onclick = () => { if (!recovery) return; draft = recovery; recovery = undefined; dirty = true; currentRecord = library.find(entry => entry.id === draft.id); $('homebrew-recovery').hidden = true; mountDocument(); $('hb-name').focus(); };
  $('homebrew-discard').onclick = () => { recovery = undefined; removeLocal(DRAFT_KEY); $('homebrew-recovery').hidden = true; status('Start with a name and parent class.'); $('hb-name').focus(); };
  $<HTMLSelectElement>('homebrew-library').onchange = () => void openSaved($<HTMLSelectElement>('homebrew-library').value);
  $('homebrew-new').onclick = () => { if (busy || recovery || !discardCurrent()) return; clearUndo(); draft = blank(); dirty = false; currentRecord = undefined; removeLocal(DRAFT_KEY); mountDocument(draft.features[0]); $('hb-name').focus(); };
  $('homebrew-duplicate').onclick = () => { if (busy || recovery) return; clearUndo(); const copy = structuredClone(draft); if (copy.id) copy.templateId = copy.id; delete copy.id; copy.revision = 0; copy.name = `${copy.name || 'Subclass'} (copy)`; copy.features.forEach(feature => delete feature.id); draft = copy; currentRecord = undefined; dirty = true; closeMenus(dialog); mountDocument(); changed(); $('hb-name').focus(); };
  $('hb-navigation').querySelectorAll<HTMLElement>('[data-section]').forEach(button => button.onclick = () => selectSection(button.dataset.section as Section, true));
  $('homebrew-save').onclick = () => void save(); $('homebrew-add-book').onclick = () => void addToHandbook(); $('homebrew-publish').onclick = () => void addToHandbook(true);
  $('homebrew-preview').onclick = () => void printPreview(); $('homebrew-edit-tab').onclick = showLivePreview;
  $('homebrew-view-editor').onclick = () => { $('homebrew-shell').dataset.view = 'editor'; updateViewButtons(); };
  $('homebrew-view-preview').onclick = showPreview;
  $('homebrew-toggle-preview').onclick = () => {
    const hide = !$('hb-live-preview').hidden; $('hb-live-preview').hidden = hide; $('homebrew-shell').classList.toggle('preview-collapsed', hide);
    $('homebrew-toggle-preview').textContent = hide ? 'Show preview' : 'Hide preview'; $('homebrew-toggle-preview').setAttribute('aria-pressed', String(!hide));
    if (hide) { $('homebrew-shell').dataset.view = 'editor'; updateViewButtons(); } else schedulePreview();
  };
  $('homebrew-source').onclick = () => { closeMenus(dialog); $('homebrew-markdown').hidden = false; selectSection(section); $('homebrew-source-close').focus(); enter($('homebrew-markdown')); };
  $('homebrew-source-close').onclick = () => { $('homebrew-markdown').hidden = true; $('homebrew-more').querySelector<HTMLElement>('summary')!.focus(); };
  $('homebrew-export').onclick = () => { closeMenus(dialog); const url = URL.createObjectURL(new Blob([generatedMarkdown(draft, lookup)], { type: 'text/markdown' })); const link = document.createElement('a'); link.href = url; link.download = `${draft.name || 'subclass'}.md`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
  $('homebrew-undo').onclick = () => { const restore = undo; clearUndo(); restore?.(); };
  dialog.addEventListener('pointerdown', event => { const activeMenu = (event.target as HTMLElement).closest('details.hb-menu'); dialog.querySelectorAll<HTMLDetailsElement>('details.hb-menu[open]').forEach(menu => { if (menu !== activeMenu) menu.open = false; }); });
  dialog.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void save(); }
    if (event.key === 'Escape') { const menu = (document.activeElement as HTMLElement | null)?.closest<HTMLDetailsElement>('details.hb-menu[open]') ?? dialog.querySelector<HTMLDetailsElement>('details.hb-menu[open]'); if (menu) { event.preventDefault(); event.stopPropagation(); menu.open = false; menu.querySelector<HTMLElement>('summary')?.focus(); } }
  });
  window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
}
