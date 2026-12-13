import { createHash } from 'node:crypto';
import { getSetting, setSetting } from '../lib/settings.js';
import { asOwner, owner } from '../lib/accounts.js';
import { currentTenant } from '../db/tenant.js';
import { VAULT_FOLDERS, renderVault } from './markdown.js';

export { renderVault } from './markdown.js';

/**
 * Mirrors everything to a GitHub repo as Obsidian-friendly markdown, using the same files as the readable copy
 * on Export (see markdown.ts). Files outside the vault's own folders are left alone.
 */

/** Folders older versions wrote. Sync clears out whatever is left in them. */
const RETIRED = ['Projects/'];

/** What sync owns: every folder the vault renders, README.md, and the retired folders. */
export const MANAGED = [...VAULT_FOLDERS, 'README.md', ...RETIRED];
const managed = (path: string) => MANAGED.some((m) => path === m || path.startsWith(m));

const config = () => ({
  token: process.env.GITHUB_TOKEN,
  repo: process.env.VAULT_REPO,
  branch: process.env.VAULT_BRANCH || 'main',
});

export async function vaultStatus() {
  // The GitHub backup is the server's, set up for the owner. Anyone else sees it as not available yet.
  if (currentTenant() && currentTenant()!.userId !== (await owner()).userId)
    return { configured: false, available: false, repo: null, lastSync: null, lastError: null, dirty: false };
  const { token, repo } = config();
  const [lastSync, lastError, dirty] = await Promise.all([
    getSetting<string | null>('vaultLastSync', null),
    getSetting<string | null>('vaultLastError', null),
    getSetting('vaultDirty', false),
  ]);
  return { configured: !!(token && repo), available: true, repo: repo ?? null, lastSync, lastError, dirty };
}

let timer: NodeJS.Timeout | null = null;

/** A backup only runs when both a token and a repo are set; a stray token alone (as in CI or tests) arms nothing. */
const configured = () => {
  const { token, repo } = config();
  return !!(token && repo) && process.env.NODE_ENV !== 'test';
};

export async function markDirty() {
  // The GitHub backup is the owner's alone, so nobody else's changes need to note anything.
  const me = currentTenant();
  if (me && me.schema !== 'public') return;
  await setSetting('vaultDirty', true);
  if (!configured() || me?.userId !== (await owner()).userId) return;
  if (timer) clearTimeout(timer);
  // Unref'd: a pending backup never keeps the process alive on its own.
  timer = setTimeout(() => void asOwner(() => syncVault()).catch(() => {}), 60_000);
  timer.unref();
}

export function startVaultSchedule() {
  if (!configured()) return;
  setTimeout(() => void asOwner(() => syncVault()).catch(() => {}), 10_000).unref();
  setInterval(() => void asOwner(() => syncVault()).catch(() => {}), 60 * 60_000).unref();
}

/* ---------- GitHub sync ---------- */

const blobSha = (content: string) => {
  const buf = Buffer.from(content, 'utf8');
  return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
};

let running: Promise<{ ok: boolean; changed?: number; error?: string }> | null = null;

export function syncVault(opts: { force?: boolean } = {}) {
  if (!running) running = doSync(opts).finally(() => (running = null));
  return running;
}

async function doSync({ force }: { force?: boolean }) {
  const { token, repo, branch } = config();
  if (!token || !repo) return { ok: false, error: 'Add GITHUB_TOKEN and VAULT_REPO secrets to turn on the markdown copy.' };
  if (!force && !(await getSetting('vaultDirty', false))) return { ok: true, changed: 0 };
  const gh = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'personal-os',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    return { status: res.status, data: data as any };
  };
  try {
    await setSetting('vaultDirty', false);
    const files = await renderVault();

    let ref = await gh(`/git/ref/heads/${branch}`);
    if (ref.status === 404 || ref.status === 409) {
      const init = await gh('/contents/README.md', {
        method: 'PUT',
        body: JSON.stringify({ message: 'Start vault', branch, content: Buffer.from(files.get('README.md')!).toString('base64') }),
      });
      if (init.status >= 300) throw new Error(`GitHub: ${init.data?.message ?? init.status}`);
      ref = await gh(`/git/ref/heads/${branch}`);
    }
    if (ref.status >= 300) throw new Error(`GitHub: ${ref.data?.message ?? ref.status}`);
    const headSha: string = ref.data.object.sha;
    const head = await gh(`/git/commits/${headSha}`);
    const tree = await gh(`/git/trees/${head.data.tree.sha}?recursive=1`);
    const existing = new Map<string, string>();
    for (const e of tree.data.tree ?? []) if (e.type === 'blob') existing.set(e.path, e.sha);

    const entries: Record<string, unknown>[] = [];
    let changed = 0;
    for (const [path, content] of files) {
      const sha = blobSha(content);
      if (existing.get(path) === sha) entries.push({ path, mode: '100644', type: 'blob', sha });
      else {
        entries.push({ path, mode: '100644', type: 'blob', content });
        changed++;
      }
    }
    for (const [path, sha] of existing) {
      if (!managed(path)) entries.push({ path, mode: '100644', type: 'blob', sha });
      else if (!files.has(path)) changed++;
    }
    if (changed === 0) {
      await setSetting('vaultLastSync', new Date().toISOString());
      await setSetting('vaultLastError', null);
      return { ok: true, changed: 0 };
    }
    const newTree = await gh('/git/trees', { method: 'POST', body: JSON.stringify({ tree: entries }) });
    if (newTree.status >= 300) throw new Error(`GitHub: ${newTree.data?.message ?? newTree.status}`);
    const commit = await gh('/git/commits', {
      method: 'POST',
      body: JSON.stringify({ message: `Sync ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`, tree: newTree.data.sha, parents: [headSha] }),
    });
    if (commit.status >= 300) throw new Error(`GitHub: ${commit.data?.message ?? commit.status}`);
    const upd = await gh(`/git/refs/heads/${branch}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.data.sha }) });
    if (upd.status >= 300) throw new Error(`GitHub: ${upd.data?.message ?? upd.status}`);
    await setSetting('vaultLastSync', new Date().toISOString());
    await setSetting('vaultLastError', null);
    return { ok: true, changed };
  } catch (e) {
    await setSetting('vaultDirty', true);
    await setSetting('vaultLastError', (e as Error).message);
    return { ok: false, error: (e as Error).message };
  }
}
