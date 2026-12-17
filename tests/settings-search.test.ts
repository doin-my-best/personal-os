import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type SettingDoc, norm, searchSettings, slug, visibleDocs } from '../src/lib/settingsSearch.js';
import { OPTION_WORDS } from '../src/lib/settingsWords.js';

// A small stand-in for Settings' own data: a few tiles, plus the real list of extra words.
const tiles: SettingDoc[] = [
  { id: 'tile-sound', title: 'Sound and haptics', path: ['Experience'], to: '/settings/sound', icon: 'headphones', color: '#B0457A', words: 'Small sounds and taps' },
  { id: 'opt-sound-haptics', title: 'Haptics', path: ['Experience', 'Sound and haptics'], to: '/settings/sound', hash: 'opt-haptics', icon: 'headphones', color: '#B0457A', words: 'A light buzz' },
  { id: 'opt-language-week', title: 'Week starts on', path: ['Experience', 'Language and region'], to: '/settings/language', hash: 'opt-week-starts-on', icon: 'globe', color: '#B0457A', words: 'Sunday Monday Saturday' },
  { id: 'tile-habits', title: 'Habits', path: ['Day'], to: '/settings/habits', icon: 'flame', color: '#C08A1E', feature: 'habits' },
  { id: 'tile-backup', title: 'GitHub backup', path: ['Connect'], to: '/settings/backup', icon: 'backup', color: '#3E5FCB', owner: true },
];
const words: SettingDoc[] = OPTION_WORDS.map((o) => ({ id: `kw-${o.tile}-${slug(o.title)}`, title: o.title, path: ['Group', o.tile], to: `/settings/${o.tile}`, hash: o.hash, icon: 'x', color: '#000', words: o.words }));
const docs = [...tiles, ...words];
const everyone = { on: () => true, isOwner: false };
const first = (q: string, ctx = everyone) => searchSettings(docs, q, ctx)[0]?.title;

test('settings search finds options by their name and by everyday words', () => {
  assert.equal(first('haptics'), 'Haptics');
  assert.equal(first('dark'), 'Light or dark mode');
  assert.equal(first('font'), 'Fonts');
  assert.equal(first('24 hour'), '12 or 24 hour clock');
  assert.equal(first('time zone'), 'Time zone');
  assert.equal(first('week starts'), 'Week starts on');
  assert.equal(first('quiet hours'), 'Quiet hours');
  assert.equal(first('subtasks'), 'Sub-tasks');
  assert.equal(first('sub-tasks'), 'Sub-tasks');
  assert.equal(first('statuses'), 'Statuses');
  assert.equal(first('full day'), 'A full day');
  assert.equal(first('passkey'), 'Passkeys');
  assert.equal(first('delete account'), 'Delete account');
  assert.equal(first('recap day'), 'Recap day and time');
  assert.equal(first('tab bar'), 'Tab bar');
  assert.ok(searchSettings(docs, 'sound', everyone).some((d) => d.title === 'Sound and haptics'));
  assert.deepEqual(searchSettings(docs, 'zzzz', everyone), []);
  assert.deepEqual(searchSettings(docs, '   ', everyone), []);
});

test('settings search leaves out what this person can’t see', () => {
  const noHabits = { on: (f: string) => f !== 'habits', isOwner: false };
  assert.ok(!searchSettings(docs, 'habits', noHabits).some((d) => d.id === 'tile-habits'));
  assert.ok(searchSettings(docs, 'habits', everyone).some((d) => d.id === 'tile-habits'));
  assert.ok(!searchSettings(docs, 'github', everyone).some((d) => d.id === 'tile-backup'));
  assert.ok(searchSettings(docs, 'github', { on: () => true, isOwner: true }).some((d) => d.id === 'tile-backup'));
  assert.equal(visibleDocs(docs, noHabits).length, docs.length - 2);
});

test('words line up however they’re typed', () => {
  assert.equal(norm('Don’t rely on color'), 'dont rely on color');
  assert.equal(norm('Date & Time'), 'date and time');
  assert.equal(slug('Week starts on'), 'week-starts-on');
});
