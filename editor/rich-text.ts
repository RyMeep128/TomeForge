import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { Markdown } from '@tiptap/markdown';
import { protectedMarkdown } from './authoring-model.js';
import { disclosure } from './authoring-ui.js';
export const escapeHtml = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export interface ReferenceChoice { id: string; name: string; type: string }
export function richText(root: HTMLElement, value: string, onChange: (markdown: string) => void, references: ReferenceChoice[] = []) {
  let original = protectedMarkdown(value) ? value : '';
  if (original) {
    const details = document.createElement('details');
    details.className = 'legacy-source';
    details.innerHTML = '<summary>Original formatting preserved</summary><p class="help">Add formatted text below. Advanced source editing is available here when you need it.</p>';
    const source = document.createElement('textarea');
    source.setAttribute('aria-label', 'Preserved original source');
    source.value = original;
    source.oninput = () => { original = source.value; notify(); };
    details.append(source); root.append(details); disclosure(details);
  }
  const toolbar = document.createElement('div');
  toolbar.className = 'rich-toolbar'; toolbar.setAttribute('role', 'toolbar'); toolbar.setAttribute('aria-label', 'Text formatting');
  const body = document.createElement('div');
  const panels = document.createElement('div'); panels.className = 'rich-panels';
  root.append(toolbar, panels, body);
  const editor = new Editor({
    injectCSS: false, element: body,
    extensions: [StarterKit.configure({ link: { openOnClick: false, protocols: ['tomeforge'] } }), TableKit, Markdown],
    content: original ? '' : value, contentType: 'markdown',
    editorProps: { attributes: { role: 'textbox', 'aria-label': root.dataset.label ?? 'Rich text description', 'aria-multiline': 'true' } },
    onUpdate: () => notify(),
  });
  function notify() { onChange([original, editor.getMarkdown()].filter(Boolean).join('\n\n')); }
  const buttons = new Map<string, HTMLButtonElement>();
  function button(label: string, action: () => unknown, holder: HTMLElement = toolbar, text = label) {
    const control = document.createElement('button'); control.type = 'button'; control.textContent = text;
    control.title = label; control.setAttribute('aria-label', label);
    control.onmousedown = event => event.preventDefault(); control.onclick = () => action();
    holder.append(control); buttons.set(label, control); return control;
  }
  const style = document.createElement('select'); style.setAttribute('aria-label', 'Text style');
  style.innerHTML = '<option value="paragraph">Normal text</option><option value="4">Heading</option><option value="5">Subheading</option>';
  style.onchange = () => style.value === 'paragraph' ? editor.chain().focus().setParagraph().run() : editor.chain().focus().setHeading({ level: Number(style.value) as 4 | 5 }).run();
  toolbar.append(style);
  button('Bold', () => editor.chain().focus().toggleBold().run(), toolbar, 'B').classList.add('format-bold');
  button('Italic', () => editor.chain().focus().toggleItalic().run(), toolbar, 'I').classList.add('format-italic');
  button('Bulleted list', () => editor.chain().focus().toggleBulletList().run(), toolbar, '• List');
  button('Numbered list', () => editor.chain().focus().toggleOrderedList().run(), toolbar, '1. List');
  const linkPanel = document.createElement('div'); linkPanel.className = 'rich-insert-panel'; linkPanel.hidden = true;
  linkPanel.innerHTML = '<label class="field"><span>Link address</span><input type="url" placeholder="https://example.com" aria-label="Link address"></label><p class="inline-error" role="status"></p>';
  panels.append(linkPanel);
  const linkInput = linkPanel.querySelector('input')!;
  const linkError = linkPanel.querySelector<HTMLElement>('.inline-error')!;
  const hidePanels = () => { linkPanel.hidden = true; referencePanel.hidden = true; };
  button('Link', () => { const open = linkPanel.hidden; hidePanels(); linkPanel.hidden = !open; if (open) { linkInput.value = editor.getAttributes('link').href ?? ''; linkError.textContent = ''; linkInput.focus(); } });
  const applyLink = () => {
    if (!/^https?:\/\/\S+$/i.test(linkInput.value.trim())) { linkError.textContent = 'Enter a full address beginning with https:// or http://.'; return; }
    editor.chain().focus().extendMarkRange('link').setLink({ href: linkInput.value.trim() }).run(); hidePanels();
  };
  button('Apply link', applyLink, linkPanel);
  button('Remove link', () => { editor.chain().focus().unsetLink().run(); hidePanels(); }, linkPanel);
  button('Cancel link', () => { hidePanels(); buttons.get('Link')?.focus(); }, linkPanel, 'Cancel');
  linkInput.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); applyLink(); } };
  const insertMenu = document.createElement('details'); insertMenu.className = 'hb-menu';
  insertMenu.innerHTML = '<summary>Insert <span aria-hidden="true">⌄</span></summary><div class="menu-panel"></div>';
  toolbar.append(insertMenu);
  const insertActions = insertMenu.querySelector<HTMLElement>('.menu-panel')!;
  button('Insert table', () => { editor.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run(); insertMenu.open = false; }, insertActions, 'Table');
  const referencePanel = document.createElement('div'); referencePanel.className = 'rich-insert-panel'; referencePanel.hidden = true;
  referencePanel.innerHTML = '<label class="field"><span>Find a spell, creature, item, or rule</span><input type="search" aria-label="Find inline reference" placeholder="Search the library…"></label><div class="reference-results"></div>';
  panels.append(referencePanel);
  const referenceInput = referencePanel.querySelector('input')!;
  const referenceResults = referencePanel.querySelector<HTMLElement>('.reference-results')!;
  function showReferences() {
    referenceResults.replaceChildren();
    const query = referenceInput.value.trim().toLowerCase();
    const matches = references.filter(entry => entry.name.toLowerCase().includes(query)).slice(0, 40);
    if (!matches.length) referenceResults.innerHTML = '<p class="help">No matching entries. Try a different name.</p>';
    for (const entry of matches) {
      const control = document.createElement('button'); control.type = 'button';
      control.innerHTML = `<strong>${escapeHtml(entry.name)}</strong><small>${escapeHtml(entry.type.replaceAll('_', ' '))}</small>`;
      control.onclick = () => { editor.chain().focus().insertContent({ type: 'text', text: entry.name, marks: [{ type: 'link', attrs: { href: `tomeforge:${entry.id}` } }] }).run(); hidePanels(); };
      referenceResults.append(control);
    }
  }
  button('Insert reference', () => { insertMenu.open = false; hidePanels(); referencePanel.hidden = false; showReferences(); referenceInput.focus(); }, insertActions, 'Content reference');
  referenceInput.oninput = showReferences;
  button('Close reference search', () => { hidePanels(); insertMenu.querySelector<HTMLElement>('summary')?.focus(); }, referencePanel, 'Close');
  button('Undo', () => editor.chain().focus().undo().run(), toolbar, '↶');
  button('Redo', () => editor.chain().focus().redo().run(), toolbar, '↷');
  buttons.get('Undo')!.title = 'Undo (Ctrl/⌘+Z)'; buttons.get('Redo')!.title = 'Redo (Ctrl/⌘+Shift+Z)';
  const tableControls = document.createElement('div'); tableControls.className = 'rich-toolbar table-context'; tableControls.hidden = true;
  tableControls.setAttribute('role', 'toolbar'); tableControls.setAttribute('aria-label', 'Table editing');
  root.insertBefore(tableControls, panels);
  button('Add row', () => editor.chain().focus().addRowAfter().run(), tableControls, '+ Row');
  button('Remove row', () => editor.chain().focus().deleteRow().run(), tableControls);
  button('Add column', () => editor.chain().focus().addColumnAfter().run(), tableControls, '+ Column');
  button('Remove column', () => editor.chain().focus().deleteColumn().run(), tableControls);
  for (const align of ['left', 'center', 'right']) button(`Align ${align}`, () => editor.chain().focus().setCellAttribute('align', align).run(), tableControls);
  function updateToolbar() {
    for (const [label, mark] of [['Bold', 'bold'], ['Italic', 'italic'], ['Bulleted list', 'bulletList'], ['Numbered list', 'orderedList']]) buttons.get(label!)!.setAttribute('aria-pressed', String(editor.isActive(mark!)));
    style.value = editor.isActive('heading', { level: 4 }) ? '4' : editor.isActive('heading', { level: 5 }) ? '5' : 'paragraph';
    tableControls.hidden = !editor.isActive('table');
    buttons.get('Undo')!.disabled = !editor.can().undo(); buttons.get('Redo')!.disabled = !editor.can().redo();
  }
  editor.on('transaction', updateToolbar); updateToolbar();
  toolbar.addEventListener('keydown', event => {
    if (!(event.target instanceof HTMLButtonElement) || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const controls = [...toolbar.querySelectorAll<HTMLElement>('button:not(:disabled),select,summary')].filter(element => element.getClientRects().length);
    const index = controls.indexOf(event.target); event.preventDefault(); controls[(index + (event.key === 'ArrowRight' ? 1 : -1) + controls.length) % controls.length]?.focus();
  });
  panels.addEventListener('keydown', event => { if (event.key === 'Escape' && (!linkPanel.hidden || !referencePanel.hidden)) { event.stopPropagation(); event.preventDefault(); hidePanels(); editor.commands.focus(); } });
  return { destroy: () => editor.destroy(), focus: () => editor.commands.focus(), html: () => editor.getHTML(), insert: (text: string) => editor.chain().focus().insertContent(text, { contentType: 'markdown' }).run() };
}
export function markdownPreview(root: HTMLElement, markdown: string) {
  const editor = new Editor({ injectCSS: false, element: root, extensions: [StarterKit.configure({ link: { openOnClick: false, protocols: ['tomeforge'] } }), TableKit, Markdown], content: markdown, contentType: 'markdown', editable: false });
  return () => editor.destroy();
}
