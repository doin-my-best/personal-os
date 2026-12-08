import assert from 'node:assert/strict';
import test from 'node:test';
import { formatClock, normalizeClock, parseClock } from '../src/lib/clock.js';

const read = (s: string) => parseClock(normalizeClock(s));

test('typed times read the way people type them', () => {
  assert.equal(read('3'), '15:00');
  assert.equal(read('3p'), '15:00');
  assert.equal(read('3am'), '03:00');
  assert.equal(read('9'), '09:00');
  assert.equal(read('12'), '12:00');
  assert.equal(read('12am'), '00:00');
  assert.equal(read('330'), '15:30');
  assert.equal(read('3:30 PM'), '15:30');
  assert.equal(read('1530'), '15:30');
  assert.equal(read('15:30'), '15:30');
  assert.equal(read('9.15'), '09:15');
  assert.equal(read('noon'), '12:00');
  assert.equal(read('06:00'), '06:00');
  assert.equal(read('25'), null);
  assert.equal(read('3:75'), null);
  assert.equal(read('soon'), null);
  assert.equal(formatClock('15:30'), '3:30 PM');
  assert.equal(formatClock('00:05'), '12:05 AM');
});
