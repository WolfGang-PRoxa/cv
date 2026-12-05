import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';

import { applyEdits, cleanEdits, textFieldsOf, textValue } from '../src/shared/cv/edits.js';
import { buildTree } from '../src/shared/cv/schema.js';

const sample = JSON.parse(fs.readFileSync(new URL('../src/shared/cv/sample-cv.json', import.meta.url), 'utf8'));
const copy = () => structuredClone(sample);
const node = (cv, id) => {
  const find = (nodes) => {
    for (const n of nodes) {
      if (n.id === id) return n;
      const found = find(n.children);
      if (found) return found;
    }
    return null;
  };
  return find(buildTree(cv));
};

describe('textFieldsOf', () => {
  it('lists the text fields of an element, not its URLs, images or settings', () => {
    const keys = textFieldsOf(sample, node(sample, 'blk-availability')).map((entry) => entry.key);
    assert.deepEqual(keys, ['label', 'text']);
    const hero = textFieldsOf(sample, node(sample, 'hero')).map((entry) => entry.key);
    assert.ok(hero.includes('firstName') && !hero.includes('photo'));
  });
});

describe('applyEdits', () => {
  it('changes only the edited texts', () => {
    const cv = applyEdits(copy(), { 'item-but': { title: 'Titre adapté' }, hero: { subtitle: 'Autre sous-titre' } });
    assert.equal(textValue(cv, 'item-but', 'title'), 'Titre adapté');
    assert.equal(cv.hero.subtitle, 'Autre sous-titre');
    assert.equal(textValue(cv, 'item-bac', 'title'), textValue(sample, 'item-bac', 'title'));
  });

  it('keeps the edits when the snapshot is rebuilt from a newer base', () => {
    const edits = { 'item-but': { title: 'Titre adapté' } };
    const newerBase = copy();
    newerBase.hero.firstName = 'Nouveau prénom';
    const rebuilt = applyEdits(structuredClone(newerBase), cleanEdits(newerBase, edits));
    assert.equal(textValue(rebuilt, 'item-but', 'title'), 'Titre adapté');
    assert.equal(rebuilt.hero.firstName, 'Nouveau prénom');
  });

  it('ignores unknown elements, unknown fields and non-text values', () => {
    const cv = applyEdits(copy(), {
      missing: { title: 'x' },
      'item-but': { photo: 'x', unknown: 'y', date: 42 },
    });
    assert.deepEqual(cv, sample);
  });
});

describe('cleanEdits', () => {
  it('drops elements that no longer exist and empty entries', () => {
    assert.deepEqual(cleanEdits(sample, { missing: { title: 'x' }, hero: {}, 'item-bac': { title: 'Bac' } }), {
      'item-bac': { title: 'Bac' },
    });
  });
});
