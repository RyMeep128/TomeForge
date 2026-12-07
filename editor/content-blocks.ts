import type { ContentBlock, SubclassDraft } from '../compiler/homebrew-subclass-types.js';
import { escapeHtml as esc, richText, type ReferenceChoice } from './rich-text.js';
import { enter, positions, settle, type EditorActions } from './authoring-ui.js';
const labels: Record<ContentBlock['type'], string> = { paragraph: 'Text', subheading: 'Subheading', bullets: 'Bulleted list', numbered: 'Numbered list', table: 'Table', spells: 'Spell table', reference: 'Content reference' };
export function contentBlocks(root: HTMLElement, blocks: ContentBlock[], draft: SubclassDraft, references: ReferenceChoice[], changed: () => void, actions?: EditorActions) {
  const views = new Map<ContentBlock, { card: HTMLElement; destroy: () => void; refresh?: () => void }>();
  const list = document.createElement('div'); list.className = 'block-list';
  const insert = document.createElement('details'); insert.className = 'hb-menu block-insert';
  insert.innerHTML = '<summary>+ Add content</summary><div class="menu-panel"></div>';
  root.append(list, insert);
  function control(parent: HTMLElement, label: string, action: () => void, disabled = false) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label; button.disabled = disabled;
    button.onclick = () => {
      const menu = button.closest<HTMLDetailsElement>('details.hb-menu');
      const trigger = menu?.querySelector<HTMLElement>(':scope > summary');
      if (menu) menu.open = false;
      action();
      if (trigger?.isConnected && (document.activeElement === button || document.activeElement === document.body)) trigger.focus({ preventScroll: true });
    }; parent.append(button); return button;
  }
  function mutate(fn: () => void) { actions?.beforeChange(); const before = positions([...views.values()].map(view => view.card)); fn(); changed(); refresh(); settle(before); }
  function removed(message: string, fn: () => void, undo: () => void) { mutate(fn); actions?.deleted(message, () => { undo(); changed(); refresh(); }); }
  function create(block: ContentBlock) {
    const card = document.createElement('section'); card.className = 'content-block';
    const toolbar = document.createElement('div'); toolbar.className = 'block-heading';
    toolbar.innerHTML = `<strong>${labels[block.type]}</strong><details class="hb-menu"><summary aria-label="${labels[block.type]} actions">More</summary><div class="menu-panel"></div></details>`;
    const menu = toolbar.querySelector<HTMLElement>('.menu-panel')!;
    control(menu, 'Move up', () => mutate(() => { const i = blocks.indexOf(block); if (i > 0) [blocks[i - 1], blocks[i]] = [blocks[i]!, blocks[i - 1]!]; })).dataset.move = 'up';
    control(menu, 'Move down', () => mutate(() => { const i = blocks.indexOf(block); if (i < blocks.length - 1) [blocks[i + 1], blocks[i]] = [blocks[i]!, blocks[i + 1]!]; })).dataset.move = 'down';
    control(menu, 'Duplicate', () => mutate(() => blocks.splice(blocks.indexOf(block) + 1, 0, structuredClone(block))));
    control(menu, 'Delete', () => { const i = blocks.indexOf(block); removed(`${labels[block.type]} removed`, () => blocks.splice(i, 1), () => blocks.splice(i, 0, block)); });
    card.append(toolbar);
    let destroy = () => {};
    let update: (() => void) | undefined;
    if ('text' in block) {
      if (block.type === 'paragraph') {
        const editorRoot = document.createElement('div'); editorRoot.dataset.label = 'Text block'; card.append(editorRoot);
        destroy = richText(editorRoot, block.text, value => { block.text = value; changed(); }, references).destroy;
      } else {
        const input = document.createElement('textarea'); input.setAttribute('aria-label', `${labels[block.type]} content`);
        input.placeholder = block.type === 'subheading' ? 'Give this section a heading' : 'Type one item on each line';
        input.value = block.text; input.oninput = () => { block.text = input.value; changed(); }; card.append(input);
      }
    }
    if (block.type === 'reference') {
      const search = document.createElement('input'); search.type = 'search'; search.placeholder = 'Find a spell, creature, item, or rule…'; search.setAttribute('aria-label', 'Find catalog content');
      const select = document.createElement('select'); select.setAttribute('aria-label', 'Content reference');
      const fill = () => {
        const selected = references.find(entry => entry.id === block.targetId);
        const matches = references.filter(entry => entry.id !== block.targetId && entry.name.toLowerCase().includes(search.value.toLowerCase())).slice(0, 80);
        select.innerHTML = '<option value="">Choose an entry…</option>' + [...(selected ? [selected] : []), ...matches].map(entry => `<option value="${entry.id}" ${entry.id === block.targetId ? 'selected' : ''}>${esc(entry.name)} · ${esc(entry.type.replaceAll('_', ' '))}</option>`).join('');
      };
      search.oninput = fill; select.onchange = () => { block.targetId = select.value; changed(); }; fill();
      const label = document.createElement('label'); label.className = 'check-field';
      const check = document.createElement('input'); check.type = 'checkbox'; check.checked = block.pageReference;
      check.onchange = () => { block.pageReference = check.checked; changed(); };
      label.append(check, 'Include a printed page reference');
      const help = document.createElement('p'); help.className = 'help'; help.textContent = 'A page reference requires the full entry in your handbook. A mention does not.';
      card.append(search, select, label, help);
    }
    if (block.type === 'spells') {
      const select = document.createElement('select'); select.setAttribute('aria-label', 'Spell grant table');
      const help = document.createElement('p'); help.className = 'help'; help.textContent = 'Add a spell group in Spells, then choose it here.';
      update = () => {
        select.innerHTML = '<option value="">Choose a spell group…</option>' + draft.spellGrants.map((grant, i) => `<option value="${i}" ${i === block.grantIndex ? 'selected' : ''}>Level ${grant.level ?? 'unset'} · ${grant.spellIds.map(id => references.find(r => r.id === id)?.name ?? id).join(', ') || 'No spells selected'}</option>`).join('');
        help.hidden = draft.spellGrants.length > 0;
      };
      select.onchange = () => { block.grantIndex = select.value === '' ? -1 : Number(select.value); changed(); }; update(); card.append(select, help);
    }
    if (block.type === 'table') {
      const tableHolder = document.createElement('div'); tableHolder.className = 'table-scroll'; card.append(tableHolder);
      const tableActions = document.createElement('div'); tableActions.className = 'table-add'; card.append(tableActions);
      const changeTable = (fn: () => void) => {
        const active = document.activeElement;
        actions?.beforeChange(); fn(); changed(); drawTable();
        if (active && !active.isConnected) tableHolder.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
      };
      const deleteTablePart = (message: string, fn: () => void, restore: () => void) => {
        changeTable(fn); actions?.deleted(message, () => { restore(); drawTable(); changed(); });
      };
      function tableMenu(parent: HTMLElement, label: string) {
        const details = document.createElement('details'); details.className = 'hb-menu table-menu';
        details.innerHTML = `<summary aria-label="${esc(label)}">⋯</summary><div class="menu-panel"></div>`; parent.append(details); return details.querySelector<HTMLElement>('.menu-panel')!;
      }
      function drawTable() {
        if (block.type !== 'table') return;
        const table = document.createElement('table'); table.className = 'visual-table';
        const thead = document.createElement('thead'), head = document.createElement('tr'); thead.append(head); table.append(thead);
        block.headers.forEach((heading, column) => {
          const th = document.createElement('th'), input = document.createElement('input'); input.value = heading; input.setAttribute('aria-label', `Column ${column + 1} heading`);
          input.oninput = () => { block.headers[column] = input.value; changed(); }; th.append(input);
          const menu = tableMenu(th, `Column ${column + 1} actions`);
          const align = document.createElement('select'); align.setAttribute('aria-label', `Column ${column + 1} alignment`);
          align.innerHTML = ['left', 'center', 'right'].map(value => `<option value="${value}" ${value === block.align[column] ? 'selected' : ''}>Align ${value}</option>`).join('');
          align.onchange = () => changeTable(() => block.align[column] = align.value as 'left' | 'center' | 'right'); menu.append(align);
          const move = (offset: number) => changeTable(() => { const to = column + offset; [block.headers[to], block.headers[column]] = [block.headers[column]!, block.headers[to]!]; [block.align[to], block.align[column]] = [block.align[column]!, block.align[to]!]; for (const row of block.rows) [row[to], row[column]] = [row[column] ?? '', row[to] ?? '']; });
          control(menu, 'Move column left', () => move(-1), column === 0);
          control(menu, 'Move column right', () => move(1), column === block.headers.length - 1);
          control(menu, 'Delete column', () => {
            const heading = block.headers[column]!, alignment = block.align[column] ?? 'left';
            const cells = new Map(block.rows.map(row => [row, row[column] ?? '']));
            deleteTablePart('Column removed', () => { block.headers.splice(column, 1); block.align.splice(column, 1); block.rows.forEach(row => row.splice(column, 1)); }, () => { block.headers.splice(column, 0, heading); block.align.splice(column, 0, alignment); block.rows.forEach(row => row.splice(column, 0, cells.get(row) ?? '')); });
          }, block.headers.length === 1);
          head.append(th);
        });
        const tbody = document.createElement('tbody'); table.append(tbody);
        block.rows.forEach((row, index) => {
          const tr = document.createElement('tr');
          block.headers.forEach((_, column) => {
            const td = document.createElement('td'), input = document.createElement('input'); input.value = row[column] ?? ''; input.style.textAlign = block.align[column] ?? 'left';
            input.setAttribute('aria-label', `Row ${index + 1} column ${column + 1}`);
            input.oninput = () => { row[column] = input.value; changed(); };
            input.onpaste = event => {
              const text = event.clipboardData?.getData('text/plain'); if (!text?.includes('\t')) return;
              event.preventDefault(); changeTable(() => text.replace(/\r?\n$/, '').split(/\r?\n/).forEach((line, dr) => {
                const cells = line.split('\t');
                while (block.headers.length < column + cells.length) { block.headers.push(`Column ${block.headers.length + 1}`); block.align.push('left'); }
                while (block.rows.length <= index + dr) block.rows.push([]);
                cells.forEach((value, dc) => block.rows[index + dr]![column + dc] = value);
              }));
              tableHolder.querySelector<HTMLInputElement>(`[aria-label="Row ${index + 1} column ${column + 1}"]`)?.focus();
            };
            td.append(input); tr.append(td);
          });
          const actionsCell = document.createElement('td'); const menu = tableMenu(actionsCell, `Row ${index + 1} actions`);
          const move = (offset: number) => changeTable(() => { const to = index + offset; [block.rows[to], block.rows[index]] = [block.rows[index]!, block.rows[to]!]; });
          control(menu, 'Move row up', () => move(-1), index === 0);
          control(menu, 'Move row down', () => move(1), index === block.rows.length - 1);
          control(menu, 'Delete row', () => deleteTablePart('Row removed', () => block.rows.splice(index, 1), () => block.rows.splice(index, 0, row)));
          tr.append(actionsCell); tbody.append(tr);
        });
        tableHolder.replaceChildren(table);
      }
      control(tableActions, '+ Row', () => changeTable(() => block.rows.push(block.headers.map(() => ''))));
      control(tableActions, '+ Column', () => changeTable(() => { block.headers.push('Column'); block.align.push('left'); block.rows.forEach(row => row.push('')); }));
      const hint = document.createElement('p'); hint.className = 'help'; hint.textContent = 'Paste cells from a spreadsheet directly into the table.'; card.append(hint); drawTable();
    }
    return { card, destroy, refresh: update };
  }
  function refresh() {
    for (const [block, view] of views) if (!blocks.includes(block)) { view.destroy(); view.card.remove(); views.delete(block); }
    for (const block of blocks) {
      let view = views.get(block);
      if (!view) { view = create(block); views.set(block, view); enter(view.card, 200); }
      const index = blocks.indexOf(block);
      view.card.dataset.blockIndex = String(index);
      view.card.querySelector<HTMLButtonElement>('[data-move="up"]')!.disabled = index === 0;
      view.card.querySelector<HTMLButtonElement>('[data-move="down"]')!.disabled = index === blocks.length - 1;
      view.refresh?.();
      const expected = list.children[index]; if (expected !== view.card) list.insertBefore(view.card, expected ?? null);
    }
  }
  for (const type of Object.keys(labels) as ContentBlock['type'][]) control(insert.querySelector<HTMLElement>('.menu-panel')!, labels[type], () => {
    insert.open = false;
    const block: ContentBlock = type === 'table' ? { type, headers: ['Result', 'Effect'], rows: [['', '']], align: ['left', 'left'] } : type === 'reference' ? { type, targetId: '', pageReference: false } : type === 'spells' ? { type, grantIndex: 0 } : { type, text: '' };
    mutate(() => blocks.push(block));
    const card = views.get(block)!.card; card.querySelector<HTMLElement>('[contenteditable="true"],textarea,input,select')?.focus();
  });
  refresh();
  return { destroy: () => { views.forEach(view => view.destroy()); views.clear(); root.replaceChildren(); }, refresh };
}
