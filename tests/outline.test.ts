import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, indentBranch, mergeUp, moveBranchDown, moveBranchUp, normalize, outdentBranch, sectionsOf, toMarkdown } from '../src/lib/outline.js';

test('markdown converts to an outline and back', () => {
  const md = '## Professional\n- Kickoff moved\n  - Tell the team\n\n## Personal\nPick up the cake\n- [ ] Call the dentist\n- [x] Book the room\n';
  const outline = fromMarkdown(md);
  assert.equal(outline, '**Professional**\n\tKickoff moved\n\t\tTell the team\n**Personal**\n\tPick up the cake\n\t[ ] Call the dentist\n\t[x] Book the room');
  const back = toMarkdown(outline);
  assert.equal(back, '- **Professional**\n\t- Kickoff moved\n\t\t- Tell the team\n- **Personal**\n\t- Pick up the cake\n\t- [ ] Call the dentist\n\t- [x] Book the room\n');
  assert.equal(fromMarkdown(back), outline);
  assert.equal(toMarkdown(''), '');
  assert.equal(fromMarkdown(''), '');
  // four-space lists, and depth jumps get clamped
  assert.equal(fromMarkdown('- a\n    - b\n            - c'), 'a\n\tb\n\t\tc');
  // empty bullets survive
  assert.equal(fromMarkdown(toMarkdown('a\n\n\tb')), 'a\n\n\tb');
});

test('branches indent, outdent, and move with their children', () => {
  const L = ['A', '\tA1', '\t\tA1a', '\tA2', 'B'];
  assert.equal(indentBranch(L, 0), null);
  assert.equal(indentBranch(L, 1), null); // a first child can't indent
  assert.deepEqual(indentBranch(L, 3)?.lines, ['A', '\tA1', '\t\tA1a', '\t\tA2', 'B']);
  assert.deepEqual(indentBranch(L, 4)?.lines, ['A', '\tA1', '\t\tA1a', '\tA2', '\tB']);
  // outdenting A1 puts it (with A1a) after A's other children
  // Outdent stays in place; the bullets below at its old level become its children.
  assert.deepEqual(outdentBranch(L, 1), { lines: ['A', 'A1', '\tA1a', '\tA2', 'B'], at: 1 });
  assert.equal(outdentBranch(L, 0), null);
  assert.deepEqual(moveBranchDown(L, 1), { lines: ['A', '\tA2', '\tA1', '\t\tA1a', 'B'], at: 2 });
  assert.deepEqual(moveBranchUp(L, 3), { lines: ['A', '\tA2', '\tA1', '\t\tA1a', 'B'], at: 1 });
  assert.deepEqual(moveBranchUp(L, 4), { lines: ['B', 'A', '\tA1', '\t\tA1a', '\tA2'], at: 0 });
  assert.equal(moveBranchUp(L, 0), null);
  assert.equal(moveBranchDown(L, 4), null);
  assert.equal(moveBranchUp(L, 1), null); // no sibling above
});

test('daily note sections come from headings or bold top-level bullets', () => {
  assert.deepEqual(sectionsOf('## Professional\n- a\n## Personal\n'), ['Professional', 'Personal']);
  assert.deepEqual(sectionsOf('- **Professional**\n\t- a\n- plain\n- **Personal**\n'), ['Professional', 'Personal']);
});

test('trailing empty bullets are not saved; empty ones in the middle are', () => {
  assert.equal(toMarkdown('a\n'), '- a\n');
  assert.equal(toMarkdown('a\n\n\t'), '- a\n');
  assert.equal(toMarkdown('\n'), '');
  assert.equal(toMarkdown('\t\n'), '');
  assert.equal(toMarkdown('a\n\nb'), '- a\n-\n- b\n');
  assert.equal(fromMarkdown(toMarkdown('a\n\nb\n')), 'a\n\nb');
  // Two empty bullets (a fresh note after Enter) save as an empty note and come back as one bullet.
  assert.equal(fromMarkdown(toMarkdown('\n')), '');
});

test('backspace merges a bullet up and its children keep their shape', () => {
  // A / B (child of A) / B1 (child of B): merging B into A moves B1 under A.
  assert.deepEqual(mergeUp(['A', '\tB', '\t\tB1', 'C'], 1), { lines: ['AB', '\tB1', 'C'], at: 0, col: 1 });
  // Merging into a deeper bullet: the children go under it.
  assert.deepEqual(mergeUp(['A', '\tA1', '\t\tA1a', 'B', '\tB1'], 3), { lines: ['A', '\tA1', '\t\tA1aB', '\t\t\tB1'], at: 2, col: 3 });
  // A to-do box is dropped when its text joins the bullet above.
  assert.deepEqual(mergeUp(['Shop', '[ ] milk'], 1), { lines: ['Shopmilk'], at: 0, col: 4 });
  assert.equal(mergeUp(['A'], 0), null);
});

test('normalize pulls bullets that jumped too deep back into a valid tree', () => {
  assert.deepEqual(normalize(['A', '\t\t\tB', '\t\t\t\tB1', '\tC']), ['A', '\tB', '\t\tB1', '\tC']);
  assert.deepEqual(normalize(['\tA', 'B']), ['A', 'B']);
  assert.deepEqual(normalize(['A', '\tB']), ['A', '\tB']);
});
