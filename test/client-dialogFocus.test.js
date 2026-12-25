// Keyboard focus of the modal layers (public/js/ui/dialogFocus.js): the Tab ring, the twin of a re-rendered control, the top dialog
import test from 'node:test';
import assert from 'node:assert/strict';
import { focusKey, nextTab, topDialog } from '../public/js/ui/dialogFocus.js';

test('nextTab: the ring closes at both ends, focus from outside comes in, the browser does the steps between', () => {
  assert.equal(nextTab(4, 3), 0);
  assert.equal(nextTab(4, 0, true), 3);
  assert.equal(nextTab(4, 1), null);
  assert.equal(nextTab(4, 1, true), null);
  assert.equal(nextTab(4, -1), 0);
  assert.equal(nextTab(4, -1, true), 3);
  assert.equal(nextTab(1, 0), 0);
  assert.equal(nextTab(0, -1), null);
});

test('focusKey: id, else name + data attributes (quotes escaped, markup caches ignored)', () => {
  const el = (o) => ({ id: '', name: '', attributes: [], ...o });
  const at = (name, value) => ({ name, value });
  assert.equal(focusKey(el({ id: 'title-start' })), '#title-start');
  assert.equal(focusKey(el({ attributes: [at('class', 'on'), at('data-set', 'ff:on'), at('data-html', '<b>')] })), '[data-set="ff:on"]');
  assert.equal(focusKey(el({ name: 'x', attributes: [at('data-a', 'q"r')] })), '[name="x"][data-a="q\\"r"]');
  assert.equal(focusKey(el({})), null);
  assert.equal(focusKey(null), null);
});

test('topDialog: a cut-in above the sheets, else the sheet opened last', () => {
  const d = (id, open, level, at) => ({ id, open, level, at });
  assert.equal(topDialog([d('status', true, 0, 1), d('trade', true, 0, 2)]).id, 'trade');
  assert.equal(topDialog([d('cutin', true, 10, 1), d('trade', true, 0, 2), d('photo', false, 20, 3)]).id, 'cutin');
  assert.equal(topDialog([d('a', false, 0, 1)]), null);
});
