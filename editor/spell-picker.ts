import type { RecordSummary } from './types.js';
import { escapeHtml, markdownPreview } from './rich-text.js';
export type SpellChoice = RecordSummary & { school?: string | null; description?: string };
export function spellPicker(root: HTMLElement, spells: SpellChoice[], selected: () => string[], select: (ids: string[]) => void) {
  root.classList.add('spell-picker');
  root.innerHTML = `<label class="field"><span>Find spells</span><input type="search" placeholder="Search by spell name…" aria-label="Find spells"></label>
    <div class="selected-spells" aria-label="Selected spells"></div>
    <details class="spell-filter-panel"><summary>Filter by level, school, or source</summary><div class="spell-filters"></div></details>
    <p class="spell-result-count help" role="status"></p><div class="spell-results"></div>`;
  const search = root.querySelector<HTMLInputElement>('input[type="search"]')!;
  const chips = root.querySelector<HTMLElement>('.selected-spells')!;
  const results = root.querySelector<HTMLElement>('.spell-results')!;
  const count = root.querySelector<HTMLElement>('.spell-result-count')!;
  const filters = { level: '', school: '', source: '' };
  let previews: (() => void)[] = [];
  function choose(id: string, include: boolean) {
    const ids = selected(); select(include ? [...new Set([...ids, id])] : ids.filter(value => value !== id));
    sync();
  }
  function sync() {
    chips.replaceChildren();
    for (const id of selected()) {
      const spell = spells.find(entry => entry.id === id);
      const button = document.createElement('button'); button.type = 'button'; button.className = 'spell-chip';
      button.textContent = `${spell?.name ?? 'Unavailable spell'} ×`; button.setAttribute('aria-label', `Remove ${spell?.name ?? 'unavailable spell'}`);
      button.onclick = () => { choose(id, false); (results.querySelector<HTMLInputElement>(`[data-spell-id="${id}"]`) ?? search).focus(); };
      chips.append(button);
    }
    if (!selected().length) chips.innerHTML = '<span class="help">Choose spells below. You can select more than one.</span>';
    results.querySelectorAll<HTMLInputElement>('[data-spell-id]').forEach(input => input.checked = selected().includes(input.dataset.spellId!));
  }
  function drawResults() {
    previews.forEach(dispose => dispose()); previews = [];
    results.replaceChildren();
    const query = search.value.trim().toLowerCase();
    const matches = spells.filter(spell => spell.name.toLowerCase().includes(query) && (!filters.level || String(spell.level) === filters.level) && (!filters.school || spell.school === filters.school) && (!filters.source || spell.source === filters.source));
    count.textContent = matches.length > 80 ? `Showing 80 of ${matches.length} spells. Search or filter to narrow the list.` : `${matches.length} ${matches.length === 1 ? 'spell' : 'spells'} found`;
    if (!matches.length) results.innerHTML = '<p class="empty-hint">No spells match. Try another name or clear the filters.</p>';
    for (const spell of matches.slice(0, 80)) {
      const row = document.createElement('div'); row.className = 'spell-result';
      const label = document.createElement('label'); label.className = 'spell-result-choice';
      const check = document.createElement('input'); check.type = 'checkbox'; check.dataset.spellId = spell.id; check.checked = selected().includes(spell.id);
      check.onchange = () => choose(spell.id, check.checked);
      const text = document.createElement('span'); text.innerHTML = `<strong>${escapeHtml(spell.name)}</strong><small>${spell.level === 0 ? 'Cantrip' : `Level ${spell.level ?? '?'}`} · ${escapeHtml(spell.school ?? 'School unspecified')} · ${escapeHtml(spell.source)}</small>`;
      label.append(check, text);
      const details = document.createElement('details'); details.className = 'spell-description';
      details.innerHTML = `<summary aria-label="Read ${escapeHtml(spell.name)}">Read description</summary><div></div>`;
      let mounted = false;
      details.ontoggle = () => { if (details.open && !mounted) { mounted = true; previews.push(markdownPreview(details.querySelector('div')!, spell.description || 'No description available.')); } };
      row.append(label, details); results.append(row);
    }
  }
  for (const kind of ['level', 'school', 'source'] as const) {
    const label = document.createElement('label'); label.textContent = kind === 'level' ? 'Spell level' : kind === 'school' ? 'School' : 'Source';
    const input = document.createElement('select'); input.setAttribute('aria-label', label.textContent!);
    const values = [...new Set(spells.map(spell => String(spell[kind] ?? '')))].filter(Boolean).sort((a, b) => kind === 'level' ? Number(a) - Number(b) : a.localeCompare(b));
    input.innerHTML = '<option value="">All</option>' + values.map(value => `<option value="${escapeHtml(value)}">${kind === 'level' && value === '0' ? 'Cantrip' : escapeHtml(value)}</option>`).join('');
    input.onchange = () => { filters[kind] = input.value; drawResults(); sync(); }; label.append(input); root.querySelector('.spell-filters')!.append(label);
  }
  const clear = document.createElement('button'); clear.type = 'button'; clear.textContent = 'Clear filters'; clear.onclick = () => {
    filters.level = filters.school = filters.source = ''; root.querySelectorAll<HTMLSelectElement>('.spell-filters select').forEach(input => input.value = ''); drawResults(); sync();
  };
  root.querySelector('.spell-filters')!.append(clear);
  search.oninput = () => { drawResults(); sync(); };
  drawResults(); sync();
  return { destroy: () => previews.forEach(dispose => dispose()), refresh: sync };
}
