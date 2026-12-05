import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';

import { renderCvHtml } from '../src/shared/cv/render.js';

const sample = JSON.parse(fs.readFileSync(new URL('../src/shared/cv/sample-cv.json', import.meta.url), 'utf8'));

function heroTag(cv) {
  return renderCvHtml(cv).match(/<header class="[^"]*"/)[0];
}

describe('renderCvHtml header', () => {
  it('keeps the photo column when there is a photo', () => {
    assert.equal(heroTag(sample), '<header class="hero"');
  });

  it('drops the photo column when the photo is removed', () => {
    const cv = structuredClone(sample);
    cv.hero.photo = '';
    assert.equal(heroTag(cv), '<header class="hero hero--no-photo"');
    assert.ok(!renderCvHtml(cv).includes('portrait-wrap'));
  });
});
