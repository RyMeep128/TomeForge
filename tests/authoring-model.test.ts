import test from 'node:test';
import assert from 'node:assert/strict';
import { featureProgressions, tableMarkdown, blockMarkdown, diagnostics, generatedMarkdown, protectedMarkdown } from '../editor/authoring-model.js';
import type { SubclassDraft } from '../compiler/homebrew-subclass-types.js';
const draft = (): SubclassDraft => ({ revision: 0, name: 'Ancient Guardians', author: 'Author', parentClassId: 'druid', selectionLevel: 2, description: 'Lore', tags: [], features: [{ name: 'Ancient Guardian', level: 2, description: 'You gain proficiency in the Nature skill.' }], spellGrants: [], expandedSpellList: [] });
test('all thirteen 2014 subclass progressions match their feature levels', () => {
    assert.deepEqual(featureProgressions, { Artificer: [3, 5, 9, 15], Barbarian: [3, 6, 10, 14], Bard: [3, 6, 14], Cleric: [1, 2, 6, 8, 17], Druid: [2, 6, 10, 14], Fighter: [3, 7, 10, 15, 18], Monk: [3, 6, 11, 17], Paladin: [3, 7, 15, 20], Ranger: [3, 7, 11, 15], Rogue: [3, 9, 13, 17], Sorcerer: [1, 6, 14, 18], Warlock: [1, 6, 10, 14], Wizard: [2, 6, 10, 14] });
});
test('visual table compilation escapes cells, supports alignment and ragged rows', () => {
    const output = tableMarkdown(['Roll', 'Effect'], [['1', 'A|B\nC'], ['2']], ['center', 'right']);
    assert.match(output, /\| :---: \| ---: \|/);
    assert.match(output, /A&#124;B<br>C/);
    assert.match(output, /\| 2 \|  \|/);
});
test('generated feature headings and mixed blocks require no handwritten markup', () => {
    const d = draft();
    d.spellGrants = [{ level: 2, spellIds: ['guidance'], alwaysPrepared: false, condition: '', behavior: 'known-free' }];
    d.features[0]!.blocks = [{ type: 'subheading', text: 'Restrictions' }, { type: 'bullets', text: 'One\nTwo' }, { type: 'numbered', text: 'First\nSecond' }, { type: 'reference', targetId: 'guidance', pageReference: false }, { type: 'spells', grantIndex: 0 }];
    const md = generatedMarkdown(d, id => id === 'guidance' ? 'Guidance' : id);
    assert.match(md, /#### Ancient Guardian/);
    assert.match(md, /Level 2 Ancient Guardians feature/);
    assert.match(md, /- One\n- Two/);
    assert.match(md, /1. First\n2. Second/);
    assert.match(md, /Guidance/);
    assert.match(md, /does not count against known spells/);
    assert.match(blockMarkdown({ type: 'reference', targetId: 'guidance', pageReference: true }, d, () => 'Guidance'), /data-page-ref="entry-guidance-1"/);
});
test('nonstandard and duplicate levels produce warnings; invalid references and levels produce errors', () => {
    const d = draft();
    d.features.push({ ...d.features[0]!, name: 'Second' });
    assert.equal(diagnostics(d, [2, 6, 10, 14]).errors.length, 0);
    d.features[1]!.level = 5;
    assert(diagnostics(d, [2, 6, 10, 14]).warnings.some(w => w.includes('nonstandard')));
    d.features[1]!.level = 21;
    assert(diagnostics(d, [2]).errors.some(w => w.includes('1 to 20')));
    d.features[0]!.blocks = [{ type: 'reference', targetId: 'missing', pageReference: false }];
    assert(diagnostics(d, [2], new Set()).errors.includes('Unresolved content reference.'));
});
test('legacy HTML, Homebrewery directives, footnotes and composition syntax are protected', () => {
    for (const value of ['{{note\nText\n}}', '<div class="wide">Text</div>', '\\page\nNext', '<Include file="secret" />', 'Text[^1]\n\n[^1]: Note', '[a]: https://example.com'])
        assert(protectedMarkdown(value), value);
    assert(!protectedMarkdown('A **bold** paragraph.\n\n- One\n- Two'));
});
