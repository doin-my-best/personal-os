import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canPour,
  movable,
  newLights,
  newSort,
  newTiles,
  pour,
  press,
  slide,
  solvable,
  solvedLights,
  solvedSort,
  solvedTiles,
  solveLights,
  sortSolvable,
  SOLVED_TILES,
} from '../src/features/play/lib.js';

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

test('lights out: solved means every light is off, and nothing else', () => {
  const off = Array(25).fill(false);
  assert.ok(solvedLights(off));
  for (let i = 0; i < 25; i++) {
    const one = off.slice();
    one[i] = true;
    assert.ok(!solvedLights(one));
  }
});

test('lights out: every generated board can be played to a win by tapping its solution', () => {
  for (let s = 1; s < 40; s++) {
    let b = newLights(seeded(s));
    const sol = solveLights(b);
    assert.ok(sol && sol.length > 0, `board ${s} has a solution`);
    for (const i of sol!) {
      assert.ok(!solvedLights(b), 'not won before the last tap');
      b = press(b, i);
    }
    assert.ok(solvedLights(b), `board ${s} ends with every light off`);
  }
});

test('color sort: pouring follows the rules, and the win check is exact', () => {
  assert.ok(canPour([[0, 1], []], 0, 1));
  assert.ok(canPour([[0, 1], [1]], 0, 1));
  assert.ok(!canPour([[0, 1], [0]], 0, 1), 'colors must match');
  assert.ok(!canPour([[0], [1, 1, 1, 1]], 0, 1), 'full tube');
  assert.ok(!canPour([[], [1]], 0, 1), 'nothing to pour');
  assert.deepEqual(pour([[0, 1], []], 0, 1), [[0], [1]]);
  assert.ok(solvedSort([[0, 0, 0, 0], [1, 1, 1, 1], [], []]));
  assert.ok(!solvedSort([[0, 0, 0], [0, 1, 1, 1], [1], []]));
});

test('color sort: new levels are shuffled, complete, and solvable', () => {
  for (let s = 1; s < 12; s++) {
    for (const colors of [3, 4]) {
      const t = newSort(colors, seeded(s));
      assert.equal(t.length, colors + 2);
      const all = t.flat().sort();
      assert.deepEqual(all, Array.from({ length: colors * 4 }, (_, i) => Math.floor(i / 4)));
      assert.ok(!solvedSort(t));
      assert.ok(sortSolvable(t));
    }
  }
});
