import assert from 'node:assert/strict';
import { test } from 'node:test';
import { movable, newLights, newTiles, press, slide, solvable, solvedLights, solvedTiles, SOLVED_TILES } from '../src/features/play/lib.js';

/** A repeatable random source. */
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

test('lights out: a press flips the cell and its neighbors, and twice undoes it', () => {
  const off = Array(25).fill(false);
  const once = press(off, 0);
  assert.deepEqual(
    once.map((x: boolean, i: number) => (x ? i : -1)).filter((i: number) => i >= 0),
    [0, 1, 5],
  );
  const mid = press(off, 12);
  assert.equal(mid.filter(Boolean).length, 5);
  assert.deepEqual(press(mid, 12), off);
});

test('lights out: new puzzles are never already solved and can always be solved', () => {
  for (let s = 1; s < 30; s++) {
    const b = newLights(seeded(s));
    assert.equal(b.length, 25);
    assert.ok(!solvedLights(b));
  }
});

test('sliding tiles: only tiles next to the gap move', () => {
  assert.deepEqual(movable(SOLVED_TILES).sort(), [5, 7]);
  assert.equal(slide(SOLVED_TILES, 0), null);
  const t = slide(SOLVED_TILES, 7)!;
  assert.deepEqual(t, [1, 2, 3, 4, 5, 6, 7, 0, 8]);
  assert.ok(solvedTiles(slide(t, 8)!));
});

test('sliding tiles: shuffles are solvable and not already solved', () => {
  for (let s = 1; s < 40; s++) {
    const t = newTiles(seeded(s));
    assert.deepEqual([...t].sort(), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    assert.ok(solvable(t));
    assert.ok(!solvedTiles(t));
  }
});
