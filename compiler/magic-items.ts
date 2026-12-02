import { isMagicItem, type Content, type MagicItem } from './model.js';
import type { Attributes } from './document.js';

export const rarityOrder = ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact', 'varies'];
export function itemRarity(c: MagicItem): string {
  return rarityOrder.includes(c.rarity) ? c.rarity : 'varies';
}
export function magicItemGroup(c: MagicItem, groupBy?: string): string {
  if (groupBy === 'rarity') return itemRarity(c).replace(/\b\w/g, s => s.toUpperCase());
  if (groupBy === 'category') return c.category.split(' (')[0]!.replace(/\b\w/g, s => s.toUpperCase());
  if (groupBy === 'source') return c.source.book;
  if (groupBy === 'letter') return c.name[0]!.toUpperCase();
  return '';
}
export function selectMagicItems(content: Iterable<Content>, attrs: Attributes): MagicItem[] {
  if (attrs.edition && attrs.edition !== '2014') throw new Error('edition must be 2014');
  if (attrs.attunement && !['true', 'false'].includes(attrs.attunement)) throw new Error('attunement must be true or false');
  if (attrs.sortBy && !['name', 'rarity'].includes(attrs.sortBy)) throw new Error('MagicItemList sortBy must be name or rarity');
  if (attrs.groupBy && !['letter', 'category', 'rarity', 'source'].includes(attrs.groupBy)) throw new Error('MagicItemList groupBy must be letter, category, rarity, or source');
  const equal = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  return [...content].filter(isMagicItem).filter(c => c.edition === '2014' &&
    (!attrs.source || equal(c.source.book, attrs.source) || c.reprints.some(r => equal(r.book, attrs.source!))) &&
    (!attrs.rarity || equal(c.rarity, attrs.rarity) || c.rarityOptions?.some(r => equal(r, attrs.rarity!))) && (!attrs.category || equal(c.category, attrs.category) || equal(c.category.split(' (')[0]!, attrs.category)) &&
    (!attrs.attunement || c.attunement.required === (attrs.attunement === 'true')))
    .sort((a, b) => {
      const group = attrs.groupBy === 'rarity' ? rarityOrder.indexOf(itemRarity(a)) - rarityOrder.indexOf(itemRarity(b)) : magicItemGroup(a, attrs.groupBy).localeCompare(magicItemGroup(b, attrs.groupBy));
      const rarity = attrs.sortBy === 'rarity' ? rarityOrder.indexOf(itemRarity(a)) - rarityOrder.indexOf(itemRarity(b)) : 0;
      return group || rarity || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    });
}

export function renderMagicItem(c: MagicItem): string {
  const additional = [...(c.variants ?? []), ...(c.states ?? [])].map(v => `#### ${v.name}\n\n${v.body}`).join('\n\n');
  return `<div class="magic-item">\n\n### ${c.name}\n\n*${c.category}, ${c.rarity}${c.attunement.required ? ` (requires attunement${c.attunement.requirement ? ' ' + c.attunement.requirement : ''})` : ''}*\n\n${c.body}\n\n${additional}\n\n<p class="item-source">${escapeHtml(c.source.book)}${c.source.page ? ' · p. ' + c.source.page : ''}</p>\n\n</div>\n\n`;
}
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
