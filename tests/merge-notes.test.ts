import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeLines } from '../server/api/notes.js';

test('a jot added elsewhere survives a save from an editor that never saw it', () => {
  const base = '## Morning\n- coffee\n## Evening\n- dinner';
  const theirs = '## Morning\n- coffee\n- jot from shortcuts\n## Evening\n- dinner';
  const mine = '## Morning\n- coffee\n- typed here\n## Evening\n- dinner';
  assert.equal(mergeLines(base, theirs, mine), '## Morning\n- coffee\n- jot from shortcuts\n- typed here\n## Evening\n- dinner');
});

test('nothing changed elsewhere: what was saved is what you get', () => {
  assert.equal(mergeLines('a\nb', 'a\nb', 'a\nb\nc'), 'a\nb\nc');
});

test('a line added at the top elsewhere stays at the top', () => {
  assert.equal(mergeLines('b', 'a\nb', 'b\nc'), 'a\nb\nc');
});

test('the same line added in both places is not doubled', () => {
  assert.equal(mergeLines('a', 'a\n- x', 'a\n- x'), 'a\n- x');
});
