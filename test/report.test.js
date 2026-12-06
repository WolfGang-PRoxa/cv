import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { fitBody, issueUrl, reportBody } from '../src/shared/report.js';

describe('signalement', () => {
  const input = { description: 'L’export PDF échoue', version: '0.9.0', system: 'Windows 10.0.26100 (x64)' };

  test('corps avec environnement, sans journal', () => {
    const body = reportBody(input);
    assert.match(body, /## Description\nL’export PDF échoue/);
    assert.match(body, /- CV Studio : 0\.9\.0\n- Système : Windows 10\.0\.26100 \(x64\)$/);
    assert.doesNotMatch(body, /Journal/);
  });

  test('journal joint dans un bloc de texte', () => {
    const body = reportBody({ ...input, logLines: ['a', 'b'] });
    assert.match(body, /## Journal \(2 dernières lignes\)\n\n```text\na\nb\n```$/);
  });

  test('un journal trop long perd ses lignes les plus anciennes', () => {
    const logLines = Array.from({ length: 200 }, (_, index) => `ligne ${index} ${'.'.repeat(60)}`);
    const body = fitBody({ ...input, logLines }, 2000);
    assert.ok(body.length <= 2000);
    assert.match(body, /ligne 199/);
    assert.doesNotMatch(body, /ligne 0 /);
  });

  test('adresse « New issue » du dépôt, titre par défaut', () => {
    const url = new URL(issueUrl('WolfGang-PRoxa/cv', input));
    assert.equal(url.origin + url.pathname, 'https://github.com/WolfGang-PRoxa/cv/issues/new');
    assert.equal(url.searchParams.get('title'), 'Problème dans CV Studio');
    assert.match(url.searchParams.get('body'), /0\.9\.0/);
  });
});
