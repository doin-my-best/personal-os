import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { shared } from '../db/client.js';
import { users } from '../db/schema.js';
import { currentTenant } from '../db/tenant.js';
import { exportAll } from '../api/data.js';
import { forEachTenant } from '../lib/accounts.js';
import { appTz, todayIn } from '../lib/dates.js';
import { sendMail } from '../lib/mail.js';
import { getSetting, setSetting } from '../lib/settings.js';
import { renderVault } from './markdown.js';
import { zipFiles } from './zip.js';

/*
 * The email backup: free, off until you turn it on. Once a week or once a month, your readable copy (.zip of
 * Markdown) and your full backup (.json, the one Import takes back) arrive in your inbox.
 */

type Every = 'off' | 'week' | 'month';
type Prefs = { every: Every; last: string | null; lastError?: string | null };
const KEY = 'backup:email';
const DAYS: Record<Exclude<Every, 'off'>, number> = { week: 7, month: 30 };
/** Email services cap attachments; past this, only the smaller readable copy goes, with a note. */
const MAX = 30 * 1024 * 1024;

const prefs = async () => ({ every: 'off', last: null, ...((await getSetting(KEY, null)) as Partial<Prefs> | null) }) as Prefs;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Builds and sends one backup to this account's email. */
export async function sendBackup() {
  const t = currentTenant();
  if (!t) throw new Error('No account to back up.');
  const [u] = await shared.select({ email: users.email }).from(users).where(eq(users.id, t.userId));
  if (!u?.email) throw new Error('This account has no email address to send to.');
  const day = todayIn();
  const at = new Date();
  const zip = Buffer.from(zipFiles(await renderVault({ madeAt: at }), { at, timeZone: appTz() }));
  const json = Buffer.from(JSON.stringify(await exportAll(), null, 2));
  const both = zip.length + json.length < MAX;
  const attachments = [
    { filename: `doin-my-best-${day}.zip`, content: zip.toString('base64') },
    ...(both ? [{ filename: `doin-my-best-${day}.json`, content: json.toString('base64') }] : []),
  ];
  const lead = both
    ? 'Here’s your backup. The .zip is the readable copy (it opens in Obsidian or any notes app). The .json is the full backup: Settings › Data › Import puts everything back from it.'
    : 'Here’s your readable backup (.zip). Your full backup was too big to email this time, so download it from Settings › Data › Export.';
  await sendMail({
    to: u.email,
    subject: `Your Doin’ My Best backup, ${day}`,
    text: `${lead}\n\nTo stop these, go to Settings › Data › Export and turn off the email backup.\n\nDoin’ My Best`,
    html: `<!doctype html><html><body style="margin:0;background:#fbfaf8;font-family:-apple-system,Segoe UI,Inter,sans-serif;color:#1c1c1e">
<div style="max-width:480px;margin:0 auto;padding:40px 24px">
<p style="font-size:13px;letter-spacing:.22em;text-transform:uppercase;color:#1f6f68;margin:0 0 24px">Doin’ My Best</p>
<p style="font-size:16px;line-height:1.55;margin:0 0 18px">${esc(lead)}</p>
<p style="font-size:14px;line-height:1.5;color:#64646a;margin:0">To stop these, go to Settings › Data › Export and turn off the email backup.</p>
</div></body></html>`,
    attachments,
  });
}

/** Sends any backup that's due, for everyone who turned it on. */
export async function runEmailBackups() {
  await forEachTenant('email backup', async () => {
    const p = await prefs();
    if (p.every === 'off') return;
    const due = !p.last || Date.now() - new Date(p.last).getTime() >= DAYS[p.every] * 86400000 - 3600000;
    if (!due) return;
    try {
      await sendBackup();
      await setSetting(KEY, { ...p, last: new Date().toISOString(), lastError: null });
    } catch (e) {
      await setSetting(KEY, { ...p, lastError: (e as Error).message });
    }
  });
}

/** Checked a few times a day while the server is awake. */
export function startEmailBackups() {
  setTimeout(() => void runEmailBackups().catch(() => {}), 2 * 60_000).unref?.();
  setInterval(() => void runEmailBackups().catch(() => {}), 3 * 60 * 60_000).unref?.();
}

export const emailBackupApi = new Hono();

emailBackupApi.get('/backup/email', async (c) => c.json(await prefs()));

emailBackupApi.patch('/backup/email', async (c) => {
  const body = z.object({ every: z.enum(['off', 'week', 'month']) }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) throw new HTTPException(400, { message: 'Choose off, weekly, or monthly.' });
  const next = { ...(await prefs()), every: body.data.every };
  await setSetting(KEY, next);
  return c.json(next);
});

/** One now, to see that it works. At most one every ten minutes. */
emailBackupApi.post('/backup/email/now', async (c) => {
  const p = await prefs();
  const recent = (await getSetting('backup:emailNow', null)) as string | null;
  if (recent && Date.now() - new Date(recent).getTime() < 10 * 60_000) throw new HTTPException(429, { message: 'One just went out. Give it a few minutes.' });
  await setSetting('backup:emailNow', new Date().toISOString());
  await sendBackup();
  await setSetting(KEY, { ...p, last: new Date().toISOString(), lastError: null });
  return c.json({ ok: true });
});
