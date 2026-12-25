import test from 'node:test';
import assert from 'node:assert/strict';
import { moneyParts, plateCards, plateHtml, plateRole, statusCardHtml } from '../public/js/ui/hudPlate.js';
import { getCards, getJobs } from '../server/data/index.js';

const meta = { cards: getCards(), jobs: getJobs(), balance: { stats: { cap: 10 } } };
const base = { id: 'c1', name: '치이카와', avatar: { character: 'chiikawa', props: {} }, money: 1300, debt: 0, stats: { int: 3, str: 5, charm: 2, luck: 10 }, cards: [], era: 'elem' };

test('plate: money number and unit are split, big numbers too', () => {
  assert.deepEqual(moneyParts(1300), { num: '1,300', unit: '만원' });
  assert.equal(moneyParts(0).unit, '만원');
  assert.match(moneyParts(123456).num, /억/);
});
test('plate: role pill = job > school > era', () => {
  assert.equal(plateRole(base, { meta }).text, '초등학생');
  assert.equal(plateRole({ ...base, school: { tier: 'college', turnsLeft: 2 } }, { meta }).text, '대학생');
  const job = getJobs().jobs[0];
  const r = plateRole({ ...base, job: { id: job.id, rank: 1, exp: 0, injured: 0 } }, { meta });
  assert.equal(r.text, job.name);
  assert.equal(r.kind, 'job');
});
test('plate: card slots add up to the hand limit (held, merit, injury, red, empty)', () => {
  const cards = [{ uid: 'k1', id: 'research' }, { uid: 'k2', id: 'merit' }, { uid: 'k3', id: 'merit' }, { uid: 'k4', id: 'injury' }, { uid: 'k5', id: 'energy' }];
  const p = plateCards({ ...base, cards }, meta);
  assert.equal(p.total, 5);
  assert.equal(p.held.length, 1);
  assert.equal(p.merits, 2);
  assert.equal(p.status.length, 1);
  assert.equal(p.red, 1);
  assert.equal(p.empty, meta.cards.handLimit - 5);
});
test('plate / status card markup: names escaped, every stat shown, changed stats lit with from → to', () => {
  const html = plateHtml({ ...base, name: '<b>x' }, { meta, color: { main: '#123456', dark: '#000', light: '#fff' } });
  assert.ok(!html.includes('<b>x</') && html.includes('&lt;b&gt;x'));
  assert.match(html, /--pc:#123456/);
  assert.equal(html.match(/plate-stat s-/g).length, 4);
  assert.match(plateHtml({ ...base, money: 0, debt: 200 }, { meta }), /빚/);
  const card = statusCardHtml(base, { meta, changed: { str: 1, money: -200 } });
  assert.match(card, /scard-stat lit up" data-from="4" data-to="5"/);
  assert.match(card, /scard-cash lit down" data-from="1500" data-to="1300"/);
  assert.equal(plateHtml(null), '');
});
