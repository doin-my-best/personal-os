import { createHash } from 'node:crypto';
import { asc } from 'drizzle-orm';
import { db } from '../db/client.js';
import { areas as areasTable, habitLogs, habits, listItems, lists, meetingPeople, notes, people, tasks } from '../db/schema.js';
import { APP_TZ } from '../lib/dates.js';
import { describeRule } from '../lib/recurrence.js';
import { extractWikilinks } from '../lib/links.js';
import { getSetting, setSetting } from '../lib/settings.js';

/**
 * Mirrors everything to a GitHub repo as Obsidian-friendly markdown:
 * Tasks/ (one list per area, plus a file for any task with a number, notes, or sub-tasks), Notes/, Meetings/, Daily/, People/, Lists/, Habits/.
 * Files outside those folders are left alone. Task lines follow the Obsidian Tasks format.
 */

const MANAGED = ['Projects/', 'Tasks/', 'Notes/', 'Meetings/', 'Daily/', 'People/', 'Lists/', 'Habits/', 'README.md'];

const config = () => ({
  token: process.env.GITHUB_TOKEN,
  repo: process.env.VAULT_REPO,
  branch: process.env.VAULT_BRANCH || 'main',
});

export async function vaultStatus() {
  const { token, repo } = config();
  const [lastSync, lastError, dirty] = await Promise.all([
    getSetting<string | null>('vaultLastSync', null),
    getSetting<string | null>('vaultLastError', null),
    getSetting('vaultDirty', false),
  ]);
  return { configured: !!(token && repo), repo: repo ?? null, lastSync, lastError, dirty };
}

let timer: NodeJS.Timeout | null = null;

/** A backup only runs when both a token and a repo are set; a stray token alone (as in CI or tests) arms nothing. */
const configured = () => {
  const { token, repo } = config();
  return !!(token && repo) && process.env.NODE_ENV !== 'test';
};

export async function markDirty() {
  await setSetting('vaultDirty', true);
  if (!configured()) return;
  if (timer) clearTimeout(timer);
  // Unref'd: a pending backup never keeps the process alive on its own.
  timer = setTimeout(() => void syncVault().catch(() => {}), 60_000);
  timer.unref();
}

export function startVaultSchedule() {
  if (!configured()) return;
  setTimeout(() => void syncVault().catch(() => {}), 10_000).unref();
  setInterval(() => void syncVault().catch(() => {}), 60 * 60_000).unref();
}

/* ---------- rendering ---------- */

const safe = (s: string) =>
  s.replace(/[\\/:*?"<>|#^[\]]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Untitled';

const day = (d: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : '');
/** The calendar day something happened, in the app's time zone. */
const localDay = (d: Date | null) =>
  d ? new Intl.DateTimeFormat('en-CA', { timeZone: APP_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d)) : '';

function frontmatter(obj: Record<string, unknown>) {
  const lines = Object.entries(obj)
    .filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0))
    .map(([k, v]) => (Array.isArray(v) ? `${k}:\n${v.map((x) => `  - ${JSON.stringify(x)}`).join('\n')}` : `${k}: ${JSON.stringify(v)}`));
  return `---\n${lines.join('\n')}\n---\n`;
}

type Task = typeof tasks.$inferSelect;

function taskLine(t: Task, label?: string) {
  const box = t.status === 'done' ? '[x]' : t.status === 'dropped' ? '[-]' : '[ ]';
  const bits = [label ?? (t.number ? `${t.number} ${t.title}` : t.title)];
  if (t.flagged) bits.push('⏫');
  if (t.recurrence) bits.push(`🔁 ${describeRule(t.recurrence).toLowerCase()}`);
  if (t.dueDate) bits.push(`📅 ${t.dueDate}`);
  if (t.status === 'waiting') bits.push('#waiting');
  if (t.status === 'someday') bits.push('#someday');
  if (t.completedAt && t.status === 'done') bits.push(`✅ ${day(t.completedAt)}`);
  return `- ${box} ${bits.join(' ')}`;
}

export async function renderVault(): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const areaNames = new Map((await db.select().from(areasTable)).map((a) => [a.id, a.name]));
  const used = new Set<string>();
  const uniquePath = (p: string, id: string) => {
    let path = p;
    if (used.has(path.toLowerCase())) path = p.replace(/\.md$/, ` ${id.slice(0, 6)}.md`);
    used.add(path.toLowerCase());
    return path;
  };

  const allTasks = await db.select().from(tasks).orderBy(asc(tasks.number), asc(tasks.dueDate), asc(tasks.createdAt));
  const allNotes = await db.select().from(notes).orderBy(asc(notes.date), asc(notes.createdAt));
  const allPeople = await db.select().from(people).orderBy(asc(people.name));
  const attendees = await db.select().from(meetingPeople);
  const allLists = await db.select().from(lists).orderBy(asc(lists.sort));
  const allItems = await db.select().from(listItems).orderBy(asc(listItems.done), asc(listItems.createdAt));

  const top = allTasks.filter((t) => !t.parentId);
  const kids = (id: string) => allTasks.filter((t) => t.parentId === id);
  const ownFile = (t: Task) => !!t.number || !!t.body.trim() || kids(t.id).length > 0;

  // Link names (file stems) for every linkable thing, so [[...]] in bodies points at real files.
  const stem = new Map<string, string>();
  for (const t of top) if (ownFile(t)) stem.set(t.id, safe(t.number ? `${t.number} ${t.title}` : t.title));
  for (const p of allPeople) stem.set(p.id, safe(p.name));
  for (const n of allNotes) {
    if (n.kind === 'daily') stem.set(n.id, n.date ?? safe(n.title));
    else if (n.kind === 'meeting') stem.set(n.id, safe(`${n.date ?? ''} ${n.title || 'Meeting'}`));
    else stem.set(n.id, safe(n.title || 'Untitled'));
  }
  const lookup = new Map<string, string>();
  for (const t of top) {
    const s = stem.get(t.id);
    if (!s) continue;
    if (t.number) lookup.set(t.number.toLowerCase(), s);
    lookup.set(t.title.toLowerCase(), s);
    lookup.set(`${t.number ?? ''} ${t.title}`.trim().toLowerCase(), s);
  }
  for (const p of allPeople) lookup.set(p.name.toLowerCase(), stem.get(p.id)!);
  for (const n of allNotes) if (n.title) lookup.set(n.title.toLowerCase(), stem.get(n.id)!);
  const fixLinks = (body: string) =>
    extractWikilinks(
      (body = body.replace(/\[\[(?:task|note|person|event):([0-9a-f-]{36})\|([^\]]+)\]\]/gi, (_m, id: string, label: string) =>
        stem.get(id.toLowerCase()) ? `[[${stem.get(id.toLowerCase())}|${label}]]` : label,
      )),
    ).reduce((b, text) => {
      const key = text.match(/^A\d{6}\b/i)?.[0].toLowerCase() ?? text.toLowerCase();
      const target = lookup.get(key) ?? lookup.get(text.toLowerCase());
      if (!target || target === text) return b;
      return b.split(`[[${text}]]`).join(`[[${target}|${text}]]`);
    }, body);
  const link = (id: string | null) => (id && stem.get(id) ? `[[${stem.get(id)}]]` : null);
  const label = (t: Task) => {
    const name = t.number ? `${t.number} ${t.title}` : t.title;
    const s = stem.get(t.id);
    return s ? (s === name ? `[[${s}]]` : `[[${s}|${name}]]`) : name;
  };

  files.set(
    'README.md',
    '# Personal OS vault\n\nA markdown copy of everything in Personal OS, updated automatically. Open this folder in Obsidian (or any editor) any time.\n',
  );

  const groups = new Map<string, Task[]>();
  for (const t of top) {
    const key = t.area ? (areaNames.get(t.area) ?? t.area) : 'Inbox';
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  for (const [name, list] of groups) {
    const closed = (t: Task) => t.status === 'done' || t.status === 'dropped';
    const lines = (ts: Task[]) =>
      ts.map((t) => [taskLine(t, label(t)), ...kids(t.id).map((k) => `    ${taskLine(k)}`)].join('\n')).join('\n');
    let md = `# ${name}\n\n${lines(list.filter((t) => !closed(t))) || '_Nothing open_'}\n`;
    const done = list.filter(closed);
    if (done.length) md += `\n## Done\n\n${lines(done)}\n`;
    files.set(`Tasks/${name}.md`, md);

    for (const t of list.filter(ownFile)) {
      const fm = frontmatter({
        number: t.number,
        area: t.area,
        status: t.status,
        due: t.dueDate,
        flagged: t.flagged || null,
        repeat: t.recurrence ? describeRule(t.recurrence) : null,
        created: day(t.createdAt),
        completed: day(t.completedAt),
        aliases: t.number ? [t.number, t.title] : [],
      });
      let body = `${fm}\n# ${t.number ? `${t.number} ` : ''}${t.title}\n\n`;
      if (t.body.trim()) body += `${fixLinks(t.body.trim())}\n\n`;
      const subs = kids(t.id);
      if (subs.length) body += `## Sub-tasks\n\n${subs.map((k) => taskLine(k)).join('\n')}\n`;
      files.set(uniquePath(`Tasks/${name}/${stem.get(t.id)}.md`, t.id), body);
    }
  }

  for (const n of allNotes) {
    if (n.kind === 'daily') {
      // Added automatically: the day's meetings and the tasks finished that day.
      const meetings = allNotes.filter((m) => m.kind === 'meeting' && m.date === n.date);
      const finished = allTasks.filter((t) => t.status === 'done' && localDay(t.completedAt) === n.date);
      let extra = '';
      if (meetings.length) extra += `- **Meetings**\n${meetings.map((m) => `\t- ${m.startTime ? `${m.startTime.slice(0, 5)} ` : ''}${link(m.id)}`).join('\n')}\n`;
      if (finished.length) extra += `- **Done**\n${finished.map((t) => `\t${taskLine(t)}`).join('\n')}\n`;
      files.set(uniquePath(`Daily/${stem.get(n.id)}.md`, n.id), `${frontmatter({ date: n.date })}\n${fixLinks(n.body).replace(/\s+$/, '')}\n${extra}`);
      continue;
    }
    if (n.kind === 'meeting') {
      const who = attendees.filter((a) => a.noteId === n.id).map((a) => link(a.personId)).filter(Boolean);
      const fm = frontmatter({ date: n.date, start: n.startTime, end: n.endTime, task: link(n.taskId), people: who });
      files.set(uniquePath(`Meetings/${stem.get(n.id)}.md`, n.id), `${fm}\n# ${n.title || 'Meeting'}\n\n${fixLinks(n.body)}\n`);
      continue;
    }
    const fm = frontmatter({ created: day(n.createdAt), updated: day(n.updatedAt), task: link(n.taskId), area: n.area });
    files.set(uniquePath(`Notes/${stem.get(n.id)}.md`, n.id), `${fm}\n# ${n.title || 'Untitled'}\n\n${fixLinks(n.body)}\n`);
  }

  for (const p of allPeople) {
    const meetings = allNotes.filter((n) => n.kind === 'meeting' && attendees.some((a) => a.noteId === n.id && a.personId === p.id));
    const f = p.fields ?? {};
    const fm = frontmatter({
      first_name: p.firstName,
      last_name: p.lastName,
      area: p.area,
      title: p.title,
      organization: p.company,
      birthday: p.birthday,
      email: f.email,
      phone: f.phone,
      address: f.address,
      nickname: f.nickname,
      pronouns: f.pronouns,
      how_met: f.howMet,
      website: f.website,
      partner: f.partner,
      kids: f.kids,
      keep_in_touch_weeks: p.keepInTouchWeeks,
    });
    let md = `${fm}\n# ${p.name}\n\n`;
    if (f.dates?.length) md += `${f.dates.map((d) => `- ${d.label}: ${d.date}`).join('\n')}\n\n`;
    if (p.body.trim()) md += `${fixLinks(p.body.trim())}\n\n`;
    if (meetings.length) md += `## Meetings\n\n${meetings.map((m) => `- ${link(m.id)}`).join('\n')}\n`;
    files.set(uniquePath(`People/${stem.get(p.id)}.md`, p.id), md);
  }

  for (const l of allLists.filter((x) => x.section !== 'gifts')) {
    const its = allItems.filter((i) => i.listId === l.id);
    files.set(
      uniquePath(`Lists/${safe(l.name)}.md`, l.id),
      `${frontmatter({ section: l.section })}\n# ${l.name}\n\n${its.map((i) => `- [${i.done ? 'x' : ' '}] ${i.title}`).join('\n')}\n`,
    );
  }

  const habitRows = await db.select().from(habits).orderBy(asc(habits.sort));
  const logs = await db.select().from(habitLogs).orderBy(asc(habitLogs.date));
  const months = [...new Set(logs.map((l) => l.date.slice(0, 7)))];
  for (const m of months) {
    const dates = [...new Set(logs.filter((l) => l.date.startsWith(m)).map((l) => l.date))];
    const head = `| Date | ${habitRows.map((h) => h.name).join(' | ')} |\n|---|${habitRows.map(() => '---').join('|')}|\n`;
    const rows = dates
      .map((d) => `| ${d} | ${habitRows.map((h) => logs.find((l) => l.habitId === h.id && l.date === d)?.value ?? '').join(' | ')} |`)
      .join('\n');
    files.set(`Habits/${m}.md`, `# Habits ${m}\n\n${head}${rows}\n`);
  }

  return files;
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
      const managed = MANAGED.some((m) => path === m || path.startsWith(m));
      if (!managed) entries.push({ path, mode: '100644', type: 'blob', sha });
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
