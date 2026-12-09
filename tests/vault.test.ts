import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';
process.env.GITHUB_TOKEN = 'test-token';
process.env.VAULT_REPO = 'me/vault';

/* A tiny in-memory stand-in for the GitHub git data API. */
type Tree = Map<string, string>; // path -> blob sha
const blobs = new Map<string, string>();
const trees = new Map<string, Tree>();
const commits = new Map<string, { tree: string; parent: string | null }>();
let head: string | null = null;
let n = 0;
const id = (p: string) => `${p}${++n}`;
const sha = (content: string) => {
  const b = Buffer.from(content);
  return createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
};

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
  const url = new URL(String(input));
  const path = url.pathname.replace('/repos/me/vault', '');
  const method = init.method ?? 'GET';
  const body = init.body ? JSON.parse(String(init.body)) : null;
  const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status });
  if (method === 'GET' && path === '/git/ref/heads/main') return head ? json(200, { object: { sha: head } }) : json(409, { message: 'Git Repository is empty.' });
  if (method === 'PUT' && path === '/contents/README.md') {
    const s = sha(Buffer.from(body.content, 'base64').toString());
    const t = id('t');
    trees.set(t, new Map([['README.md', s]]));
    head = id('c');
    commits.set(head, { tree: t, parent: null });
    return json(201, {});
  }
  if (method === 'GET' && path.startsWith('/git/commits/')) return json(200, { tree: { sha: commits.get(path.split('/').pop()!)!.tree } });
  if (method === 'GET' && path.startsWith('/git/trees/')) {
    const t = trees.get(path.split('/').pop()!)!;
    return json(200, { tree: [...t].map(([p, s]) => ({ path: p, type: 'blob', sha: s })) });
  }
  if (method === 'POST' && path === '/git/trees') {
    const t: Tree = new Map();
    for (const e of body.tree) {
      const s = e.sha ?? sha(e.content);
      if (e.content) blobs.set(s, e.content);
      t.set(e.path, s);
    }
    const tid = id('t');
    trees.set(tid, t);
    return json(201, { sha: tid });
  }
  if (method === 'POST' && path === '/git/commits') {
    const c = id('c');
    commits.set(c, { tree: body.tree, parent: body.parents[0] });
    return json(201, { sha: c });
  }
  if (method === 'PATCH' && path === '/git/refs/heads/main') {
    head = body.sha;
    return json(200, {});
  }
  return realFetch(input, init);
}) as typeof fetch;

const { app } = await import('../server/index.js');
const { syncVault } = await import('../server/export/vault.js');

const call = async (method: string, path: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return res.json() as Promise<any>;
};

const files = () => [...trees.get(commits.get(head!)!.tree)!.keys()].sort();

test('first sync starts an empty repo and writes the vault', async () => {
  await call('POST', '/api/tasks?date=2026-12-04', { title: 'Q1 planning', area: 'work', body: 'Goals for the quarter' });
  const r = await syncVault({ force: true });
  assert.equal(r.ok, true, r.error);
  assert.ok(files().includes('Tasks/Work/Q1 planning.md'));
  assert.ok(files().includes('Lists/Watch.md'));
});

test('no changes means no new commit; your own files are left alone', async () => {
  const before = head;
  const r = await syncVault({ force: true });
  assert.equal(r.changed, 0);
  assert.equal(head, before);

  // Simulate a file added by hand outside the managed folders.
  const t = new Map(trees.get(commits.get(head!)!.tree)!);
  t.set('My scratch.md', sha('hi'));
  const tid = id('t');
  trees.set(tid, t);
  const c = id('c');
  commits.set(c, { tree: tid, parent: head });
  head = c;

  await call('POST', '/api/tasks?date=2026-12-04', { title: 'Renamed later', area: 'work', body: 'Some notes' });
  const r2 = await syncVault({ force: true });
  assert.equal(r2.ok, true);
  assert.ok(files().includes('My scratch.md'));
  assert.ok(files().includes('Tasks/Work/Renamed later.md'));
});

test('renaming a project replaces the old file', async () => {
  const work = await call('GET', '/api/actions?area=work');
  const p = work.tasks.find((x: any) => x.title === 'Renamed later');
  await call('PATCH', `/api/tasks/${p.id}`, { title: 'Holiday card' });
  await syncVault({ force: true });
  assert.ok(files().includes('Tasks/Work/Holiday card.md'));
  assert.ok(!files().includes('Tasks/Work/Renamed later.md'));
});

test('events sync, and folders older versions wrote are cleared out', async () => {
  // A leftover from when the vault had a Projects folder.
  const t = new Map(trees.get(commits.get(head!)!.tree)!);
  t.set('Projects/Old project.md', sha('old'));
  const tid = id('t');
  trees.set(tid, t);
  const c = id('c');
  commits.set(c, { tree: tid, parent: head });
  head = c;

  await call('POST', '/api/events', { title: 'Team lunch', date: '2026-12-11', startTime: '12:00', endTime: '13:00' });
  const r = await syncVault({ force: true });
  assert.equal(r.ok, true, r.error);
  assert.ok(files().includes('Events/2026-12-11 Team lunch.md'));
  assert.ok(!files().some((f) => f.startsWith('Projects/')));
  assert.ok(files().includes('My scratch.md'), 'your own files still stay');
});
