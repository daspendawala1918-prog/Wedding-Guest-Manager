// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { effectiveInvited, effectiveExpected, confirmedPeople, giftPending, summarise, alerts, duplicateNameMap, mergePatch, toCSV, matchesSearch } from '../js/logic.js';

const g = (o) => ({ status: 'Active', rsvp: 'Not contacted', entry_type: 'Guest', invitation_status: 'Pending', ...o });

test('declined guest stays in invited count but not expected', () => {
  const x = g({ invited: 4, expected: 2, rsvp: 'Not attending' });
  assert.equal(effectiveInvited(x), 4);
  assert.equal(effectiveExpected(x), 0);
});

test('do not invite zeroes both', () => {
  const x = g({ invited: 4, expected: 2, rsvp: 'Do not invite' });
  assert.equal(effectiveInvited(x), 0);
  assert.equal(effectiveExpected(x), 0);
});

test('unknown expected stays blank, not zero', () => {
  assert.equal(effectiveExpected(g({ invited: 4 })), null);
  assert.equal(effectiveExpected(g({ invited: 4, expected: 0 })), 0);
});

test('confirmed people only when RSVP confirmed', () => {
  assert.equal(confirmedPeople(g({ expected: 3, rsvp: 'Likely attending' })), 0);
  assert.equal(confirmedPeople(g({ expected: 3, rsvp: 'Confirmed' })), 3);
});

test('gift pending never negative and independent of attendance', () => {
  assert.equal(giftPending(g({ gift_planned: 2, gift_given: 5 })), 0);
  assert.equal(giftPending(g({ gift_planned: 2, gift_given: 1, rsvp: 'Not attending' })), 1);
});

test('review / hold / removed rows never count', () => {
  const s = summarise([g({ invited: 4 }), g({ invited: 9, status: 'To review' }), g({ invited: 9, status: 'On hold' }), g({ invited: 9, status: 'Removed' })]);
  assert.equal(s.entries, 1);
  assert.equal(s.invited, 4);
  assert.equal(s.toReview, 1);
  assert.equal(s.onHold, 1);
});

test('summary splits local / hotel / home and counts unknown', () => {
  const s = summarise([
    g({ invited: 4, expected: 2, guest_type: 'Hotel', rsvp: 'Confirmed' }),
    g({ invited: 2, expected: 2, guest_type: 'Home guest' }),
    g({ invited: 3, guest_type: 'Local' }),
  ]);
  assert.deepEqual([s.invited, s.expected, s.confirmed, s.hotel, s.home, s.local, s.expectedUnknown], [9, 4, 2, 2, 2, 0, 1]);
});

test('event counts skip declined rows', () => {
  const s = summarise([g({ ev_wedding: 3 }), g({ ev_wedding: 5, rsvp: 'Not attending' })]);
  assert.equal(s.events.ev_wedding, 3);
});

test('alerts: hotel without stay name, duplicates', () => {
  const rows = [g({ name: 'Bhavnaben', invited: 2, expected: 2, guest_type: 'Hotel' }), g({ name: 'bhavnaben ', invited: 1 })];
  const a = alerts(rows[0], duplicateNameMap(rows));
  assert.ok(a.includes('Stay not arranged'));
  assert.ok(a.includes('Same name appears twice'));
});

test('merge keeps target values and combines sources', () => {
  const p = mergePatch({ name: 'A', sources: ['Saravni G6'], mobile: '1' }, { name: 'A2', sources: ['Saravni CJ6'], mobile: '2', city: 'Rajkot' });
  assert.deepEqual(p.sources, ['Saravni G6', 'Saravni CJ6']);
  assert.equal(p.mobile, undefined);
  assert.equal(p.city, 'Rajkot');
});

test('csv escapes commas and formula-looking text', () => {
  const csv = toCSV([g({ id: 'G1', name: 'A, B', notes: '=SUM(1)' })]);
  assert.ok(csv.includes('"A, B"'));
  assert.ok(csv.includes("'=SUM(1)"));
});

test('search across manav names', () => {
  assert.ok(matchesSearch(g({ name: 'Sunil bhai', manav_names: ['SUNILBHAI PARIKH'] }), 'parikh'));
});

import { sortGuests } from '../js/logic.js';
test('sorts by name ignoring case, and by group order', () => {
  const rows = [{ name: 'bharat', group_name: 'B' }, { name: 'Amit', group_name: 'B' }, { name: 'Chetan', group_name: 'A' }];
  assert.deepEqual(sortGuests(rows, 'az').map((r) => r.name), ['Amit', 'bharat', 'Chetan']);
  assert.deepEqual(sortGuests(rows, 'za').map((r) => r.name), ['Chetan', 'bharat', 'Amit']);
  assert.deepEqual(sortGuests(rows, 'group', new Map([['A', 1], ['B', 2]])).map((r) => r.name), ['Chetan', 'Amit', 'bharat']);
});
test('most invited first puts unknown counts last', () => {
  const rows = [{ name: 'A', invited: null }, { name: 'B', invited: 5 }, { name: 'C', invited: 2 }];
  assert.deepEqual(sortGuests(rows, 'invited').map((r) => r.name), ['B', 'C', 'A']);
});

test('column sort: blanks last both ways, numbers numeric', () => {
  const rows = [{ name: 'A', invited: 10 }, { name: 'B', invited: null }, { name: 'C', invited: 9 }];
  assert.deepEqual(sortGuests(rows, 'col:invited:asc').map((r) => r.name), ['C', 'A', 'B']);
  assert.deepEqual(sortGuests(rows, 'col:invited:desc').map((r) => r.name), ['A', 'C', 'B']);
});
test('event invited ticks count invited people separately from expected', () => {
  const s = summarise([
    g({ invited: 4, inv_wedding: true, ev_wedding: 3 }),
    g({ invited: 2, inv_wedding: true }),
    g({ invited: 5, inv_sangeet: true, rsvp: 'Do not invite' }),
  ]);
  assert.equal(s.eventInvited.ev_wedding, 6);
  assert.equal(s.eventEntries.ev_wedding, 2);
  assert.equal(s.events.ev_wedding, 3);
  assert.equal(s.eventInvited.ev_sangeet, 0);
});
