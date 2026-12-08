import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';

const { app } = await import('../server/index.js');
const { CATALOG } = await import('../server/lib/collection.js');

const FIGURES = ['walk', 'jog', 'parkour', 'wheelchair', 'skate', 'swim', 'surf', 'dog', 'together', 'hover', 'moto', 'stroller', 'astro', 'rain'];

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json()) as any };
}

test('every figure can be chosen as the dot', async () => {
  for (const id of FIGURES) {
    assert.equal((await call('PATCH', '/api/settings', { dotStyle: id })).status, 200, id);
    assert.equal((await call('GET', '/api/settings')).data.dotStyle, id);
  }
  assert.equal((await call('PATCH', '/api/settings', { dotStyle: 'shoulders' })).status, 400);
});

test('every figure is in the Collection; walking is free and the rest are earned', () => {
  for (const id of FIGURES) {
    const item = CATALOG.find((i) => i.id === `dot:${id}`);
    assert.ok(item, id);
    if (id === 'walk') assert.equal(item.free, true);
    else assert.ok(!item.free && (item.rule || item.by), `${id} has a way to earn it`);
  }
});
