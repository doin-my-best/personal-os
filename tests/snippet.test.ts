import assert from 'node:assert/strict';
import { test } from 'node:test';
import { snippet } from '../server/api/notes.js';

test('note previews show names, not the ids behind mentions', () => {
  assert.equal(snippet('- Spoke with [[person:70186cc628784ec594c71e28803a08cf|Jen]] about the deck'), 'Spoke with Jen about the deck');
  assert.equal(snippet('- See [[Museum ideas]] for more'), 'See Museum ideas for more');
  assert.equal(snippet('- **Professional**\n\t- [ ] Book the check-in\n- **Personal**'), 'Professional Book the check-in Personal');
});
