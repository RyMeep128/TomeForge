import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, requestUrl } from '../scripts/check-content-sites.js';

const entry = { name: 'Clawfoot', kind: 'creature', category: 'wild-shape', status: 'unverified', source: { book: 'ERLW' } };
test('site discovery distinguishes exact candidates, aliases, reprints and purchase redirects', () => {
  const html = `<a href="/monsters/1-clawfoot">Clawfoot</a><span class="source">Eberron: Rising from the Last War</span>
    <a href="/monsters/2-clawfoot-raptor">Clawfoot Raptor</a>
    <a href="/monsters/3-clawfoot">Clawfoot</a><span class="source">Other Book</span>`;
  const ddb = classify('dndbeyond', entry, 200, requestUrl('dndbeyond', entry), html);
  assert.equal(ddb.status, 'candidate'); assert.equal(ddb.candidates.length, 2);
  assert.equal(ddb.candidates[0]?.source, 'Eberron: Rising from the Last War');
  assert.equal(classify('roll20', entry, 200, 'https://marketplace.roll20.net/browse/bundle/4506/', '<h1>Clawfoot</h1>').status, 'purchase-required');
  assert.equal(classify('roll20', entry, 200, requestUrl('roll20', entry), '<h1>Clawfoot</h1>').status, 'candidate');
  assert.equal(classify('roll20', entry, 200, requestUrl('roll20', entry), '<h1>Search</h1>').status, 'review');
});
test('access challenges, redirects, changed markup and missing endpoints never count as matches', () => {
  for (const status of [401, 403, 429]) assert.equal(classify('dndbeyond', entry, status, requestUrl('dndbeyond', entry), '').status, 'blocked');
  assert.equal(classify('dndbeyond', entry, 200, requestUrl('dndbeyond', entry), '<title>Just a moment</title>').status, 'blocked');
  assert.equal(classify('roll20', entry, 404, requestUrl('roll20', entry), '').status, 'not-found');
  assert.equal(classify('dndbeyond', entry, 200, requestUrl('dndbeyond', entry), '<html>Changed markup</html>').status, 'review');
  assert.equal(classify('roll20', entry, 200, 'https://app.roll20.net/login', '<h1>Clawfoot</h1>').status, 'review');
  assert.match(requestUrl('roll20', { ...entry, name: 'Summon Draconic Spirit' }), /Summon%20Draconic%20Spirit$/);
});
