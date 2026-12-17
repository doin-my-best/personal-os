import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { and, desc, eq, gt, isNull, lt, ne, sql } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { migrationsFolder, onOneConnection, shared as db } from './db/client.js';
import { challenges, credentials, emailCodes, sessions, users } from './db/schema.js';
import { type Tenant, createUser, currentTenant, dropSchema, isTimeZone, markRequestFor, withTenant } from './db/tenant.js';
import { codeEmail, sendMail } from './lib/mail.js';
import { seed } from './lib/seed.js';
import { beginGettingStarted } from './api/gettingStarted.js';
import { getCaptureToken, getSetting, setSetting } from './lib/settings.js';
import { allTenants, owner } from './lib/accounts.js';
import { markDirty } from './export/vault.js';
import { cancelBillingForDeletion } from './api/billing.js';

const SESSION_COOKIE = 'pos_session';
const CHALLENGE_COOKIE = 'pos_chal';
const SESSION_DAYS = 180;

const devBypass = () => process.env.DEV_AUTH_BYPASS === '1' && process.env.NODE_ENV !== 'production';

/**
 * Public addresses that may front the app. The Cloudflare Worker for doinmybest.com/os sends its
 * address in X-App-Host; only hosts listed here are believed. Passkeys belong to the address they
 * were made on, so this decides which passkeys a sign-in uses.
 */
const PUBLIC_HOSTS = (process.env.PUBLIC_HOSTS ?? 'doinmybest.com')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

/** The address people actually see (doinmybest.com through the Worker), for links that send them back here. */
export function publicOrigin(c: Context) {
  return rp(c).origin;
}

function rp(c: Context) {
  const url = new URL(c.req.url);
  const appHost = c.req.header('x-app-host')?.trim().toLowerCase();
  const fronted = appHost && PUBLIC_HOSTS.includes(appHost) ? appHost : null;
  const proto = fronted ? 'https' : c.req.header('x-forwarded-proto')?.split(',')[0]?.trim() || url.protocol.replace(':', '');
  const host = fronted || c.req.header('x-forwarded-host') || c.req.header('host') || url.host;
  const origin = process.env.APP_ORIGIN || `${proto}://${host}`;
  return { origin, rpID: new URL(origin).hostname, secure: origin.startsWith('https:') };
}

/** The sign-in routes' path, with the /os prefix when the request came in under it. */
const authPath = (c: Context) => (c.req.path.startsWith('/os/') ? '/os/api/auth' : '/api/auth');

const hash = (s: string) => createHash('sha256').update(s).digest('hex');

/** A passkey's user handle: the account's id, as bytes. */
const userHandle = (id: string) => new Uint8Array(Buffer.from(id.replaceAll('-', ''), 'hex'));

async function storeChallenge(c: Context, challenge: string) {
  const id = randomBytes(16).toString('base64url');
  await db.delete(challenges).where(lt(challenges.expiresAt, new Date()));
  await db.insert(challenges).values({ id, challenge, expiresAt: new Date(Date.now() + 5 * 60_000) });
  setCookie(c, CHALLENGE_COOKIE, id, { httpOnly: true, sameSite: 'Strict', secure: rp(c).secure, path: authPath(c), maxAge: 300 });
}

async function takeChallenge(c: Context): Promise<string | null> {
  const id = getCookie(c, CHALLENGE_COOKIE);
  if (!id) return null;
  deleteCookie(c, CHALLENGE_COOKIE, { path: authPath(c) });
  const [row] = await db.select().from(challenges).where(and(eq(challenges.id, id), gt(challenges.expiresAt, new Date())));
  await db.delete(challenges).where(eq(challenges.id, id));
  return row?.challenge ?? null;
}

async function startSession(c: Context, userId: string) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(sessions).values({ tokenHash: hash(token), expiresAt, userId, userAgent: (c.req.header('user-agent') ?? '').slice(0, 400) || null, lastSeenAt: new Date() });
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: rp(c).secure,
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  });
}

/** Who this request is signed in as, or null. */
export async function sessionTenant(c: Context): Promise<Tenant | null> {
  if (devBypass()) return owner();
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const [row] = await db
    .select({ userId: users.id, schema: users.schema })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hash(token)), gt(sessions.expiresAt, new Date())));
  if (row) void noteSeen(hash(token), c.req.header('user-agent'));
  return row ?? null;
}

/** Marks a sign-in as used just now, at most once every ten minutes, so Devices can say when each was last active. */
const seenAt = new Map<string, number>();
async function noteSeen(tokenHash: string, ua?: string) {
  const now = Date.now();
  if (now - (seenAt.get(tokenHash) ?? 0) < 10 * 60_000) return;
  seenAt.set(tokenHash, now);
  if (seenAt.size > 5000) seenAt.clear();
  await db.update(sessions).set({ lastSeenAt: new Date(now) }).where(eq(sessions.tokenHash, tokenHash)).catch(() => {});
  // Sign-ins from before Devices existed learn their browser the next time they're used.
  if (ua) await db.update(sessions).set({ userAgent: ua.slice(0, 400) }).where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.userAgent))).catch(() => {});
}

export async function isAuthed(c: Context): Promise<boolean> {
  return !!(await sessionTenant(c));
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Signed in: the rest of the request runs as that person, on their own data. */
export const requireAuth: MiddlewareHandler = async (c, next) => {
  if (currentTenant()) return next();
  const t = await sessionTenant(c);
  if (!t) return c.json({ error: 'Not signed in' }, 401);
  markRequestFor(t);
  await withTenant(t, async () => {
    await next();
    await afterChange(c);
  });
};

/** Any successful change marks that person's markdown copy as out of date. */
async function afterChange(c: Context) {
  const m = c.req.method;
  const p = c.req.path.replace(/^\/os(?=\/)/, '');
  if (m === 'GET' || c.res.status >= 300) return;
  if (['/api/auth', '/api/vault', '/api/folds', '/api/push', '/api/stripe'].some((x) => p.startsWith(x))) return;
  await markDirty().catch(() => {});
}

/** Session or a capture token (for iOS Shortcuts). Each person's token signs in as them. */
export const requireAuthOrCaptureToken: MiddlewareHandler = async (c, next) => {
  if (currentTenant()) return next();
  const t = await sessionTenant(c);
  if (t) {
    markRequestFor(t);
    return withTenant(t, async () => {
      await next();
      await afterChange(c);
    });
  }
  const header = c.req.header('authorization') ?? '';
  const given = header.replace(/^Bearer\s+/i, '');
  if (given) {
    for (const p of await allTenants()) {
      const token = await withTenant(p, () => getCaptureToken());
      if (safeEqual(given, token)) {
        markRequestFor(p);
        return withTenant(p, async () => {
          await next();
          await afterChange(c);
        });
      }
    }
  }
  return c.json({ error: 'Not signed in' }, 401);
};

export const auth = new Hono();

auth.get('/state', async (c) => {
  const [anyCred] = await db.select({ id: credentials.id }).from(credentials).limit(1);
  const me = await sessionTenant(c);
  // Whether the intro tour is still to come, so the app can open it before anything else paints.
  const tour = me ? await withTenant(me, async () => !(await getSetting('onboardingSeen', false))) : false;
  return c.json({ registered: !!anyCred, authed: !!me, account: me?.userId ?? null, tour, setupCodeConfigured: !!process.env.SETUP_CODE });
});

auth.post('/register/options', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { setupCode?: string };
  const me = await sessionTenant(c);
  const authed = !!me;
  // Signed in: add another device. Signed out: the setup code is required (first setup, or recovery).
  let viaSetup = false;
  if (!authed) {
    const code = process.env.SETUP_CODE;
    if (!code) return c.json({ error: 'Add a SETUP_CODE secret on the server first.' }, 400);
    if (!body.setupCode || !safeEqual(body.setupCode.trim(), code)) return c.json({ error: 'That setup code doesn’t match.' }, 403);
    viaSetup = true;
  }
  // The setup code is the owner's way in; a signed-in person adds a device to their own account.
  const who = me ?? (await owner());
  const existing = await db.select().from(credentials).where(eq(credentials.userId, who.userId));
  const { rpID } = rp(c);
  const options = await generateRegistrationOptions({
    rpName: 'Doin’ My Best',
    rpID,
    // What a password manager shows for this passkey: your email, or the owner's name.
    userName: (await db.select({ email: users.email }).from(users).where(eq(users.id, who.userId)))[0]?.email || process.env.OWNER_NAME || 'Steven',
    userID: userHandle(who.userId),
    attestationType: 'none',
    excludeCredentials: existing.map((e) => ({ id: e.id, transports: e.transports ? e.transports.split(',') : undefined })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
  });
  await storeChallenge(c, `${viaSetup ? 'setup' : 'add'}:${who.userId}:${options.challenge}`);
  return c.json(options);
});

auth.post('/register/verify', async (c) => {
  const body = await c.req.json();
  const raw = await takeChallenge(c);
  if (!raw) return c.json({ error: 'That took too long. Try again.' }, 400);
  const [how, forUser, expectedChallenge] = raw.split(':');
  const viaSetup = how === 'setup';
  const me = await sessionTenant(c);
  if (!viaSetup && me?.userId !== forUser) return c.json({ error: 'Sign in first, then try that again.' }, 401);
  const { origin, rpID } = rp(c);
  try {
    const v = await verifyRegistrationResponse({ response: body.response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID });
    if (!v.verified) return c.json({ error: 'That passkey didn’t check out. Try again.' }, 400);
    const cred = v.registrationInfo.credential;
    await db.insert(credentials).values({
      id: cred.id,
      publicKey: Buffer.from(cred.publicKey).toString('base64url'),
      counter: cred.counter,
      transports: cred.transports?.join(',') ?? null,
      label: typeof body.label === 'string' ? body.label.slice(0, 60) : null,
      userId: forUser,
    });
    if (!me) await startSession(c, forUser);
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});

auth.post('/login/options', async (c) => {
  const options = await generateAuthenticationOptions({ rpID: rp(c).rpID, userVerification: 'preferred' });
  await storeChallenge(c, options.challenge);
  return c.json(options);
});

auth.post('/login/verify', async (c) => {
  const body = await c.req.json();
  const expectedChallenge = await takeChallenge(c);
  if (!expectedChallenge) return c.json({ error: 'That took too long. Try again.' }, 400);
  const [cred] = await db.select().from(credentials).where(eq(credentials.id, body.response?.id ?? ''));
  if (!cred) return c.json({ error: 'This passkey isn’t registered here.' }, 400);
  const { origin, rpID } = rp(c);
  try {
    const v = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: cred.id,
        publicKey: new Uint8Array(Buffer.from(cred.publicKey, 'base64url')),
        counter: cred.counter,
        transports: cred.transports ? cred.transports.split(',') : undefined,
      },
    });
    if (!v.verified) return c.json({ error: 'Sign-in didn’t go through. Try again.' }, 400);
    await db.update(credentials).set({ counter: v.authenticationInfo.newCounter }).where(eq(credentials.id, cred.id));
    if (!cred.userId) return c.json({ error: 'This passkey isn’t linked to an account.' }, 400);
    await startSession(c, cred.userId);
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
});

auth.post('/logout', async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hash(token)));
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

auth.get('/passkeys', requireAuth, async (c) => {
  const me = currentTenant()!;
  const rows = await db
    .select({ id: credentials.id, label: credentials.label, createdAt: credentials.createdAt })
    .from(credentials)
    .where(eq(credentials.userId, me.userId));
  return c.json(rows);
});

/* ---------- Email codes: sign up or sign in with a 6-digit code ---------- */

const emailSchema = z.string().trim().toLowerCase().email().max(200);
const CODE_MINUTES = 10;
const MAX_TRIES = 5;

/** A light brake on code requests: per address in the database, per connection in memory. */
const recentByIp = new Map<string, number[]>();

/**
 * Hourly housekeeping: expired sign-ins, used-up codes and challenges, and the in-memory record of who asked
 * for codes recently. Keeps the tables and the memory from slowly filling up.
 */
export async function tidyAuth() {
  const now = new Date();
  const hourAgo = new Date(now.getTime() - 60 * 60_000);
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.delete(challenges).where(lt(challenges.expiresAt, now));
  // Codes stay an hour past sending, since the hourly limit on codes counts them.
  await db.delete(emailCodes).where(and(lt(emailCodes.expiresAt, now), lt(emailCodes.createdAt, hourAgo)));
  for (const [ip, list] of recentByIp) {
    const keep = list.filter((t) => now.getTime() - t < 60 * 60_000);
    if (keep.length) recentByIp.set(ip, keep);
    else recentByIp.delete(ip);
  }
}
function ipAllowed(c: Context) {
  // The first forwarded-for address. Cloudflare's own header isn't used: if a Worker sits in front, it can hold
  // the Worker's address for everyone, and then one busy hour would stop sign-ups for all. The per-email and
  // site-wide caps cover what a faked address could get around.
  const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('cf-connecting-ip')?.trim() || 'local';
  const now = Date.now();
  const list = (recentByIp.get(ip) ?? []).filter((t) => now - t < 60 * 60_000);
  if (list.length >= 20) return false;
  list.push(now);
  recentByIp.set(ip, list);
  return true;
}

/** A site-wide limit, adjustable with a server secret of the same name. */
const limit = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/**
 * New accounts each get their own set of tables, so they're the expensive thing to flood. Past this many in an
 * hour, sign-up pauses for a bit (signing in to an existing account is never affected).
 */
async function newAccountsAllowed() {
  const since = new Date(Date.now() - 60 * 60_000);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(users).where(gt(users.createdAt, since));
  return n < limit('SIGNUP_HOURLY_LIMIT', 60);
}

async function sendCode(email: string) {
  const since = new Date(Date.now() - 60 * 60_000);
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(emailCodes)
    .where(and(eq(emailCodes.email, email), gt(emailCodes.createdAt, since)));
  if (n >= 5) throw new HTTPException(429, { message: 'That’s a lot of codes. Try again in a little while.' });
  // And a ceiling for the whole site, so a flood of sign-up emails can't run through the mail quota.
  const [{ all }] = await db.select({ all: sql<number>`count(*)::int` }).from(emailCodes).where(gt(emailCodes.createdAt, since));
  if (all >= limit('CODES_HOURLY_LIMIT', 300)) throw new HTTPException(429, { message: 'Lots of people are signing in right now. Try again in a few minutes.' });
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await db.delete(emailCodes).where(and(eq(emailCodes.email, email), lt(emailCodes.expiresAt, new Date())));
  await db.insert(emailCodes).values({ email, codeHash: hash(`${email}:${code}`), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) });
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  await sendMail(codeEmail(email, code, !existing));
}

/** True when the code is right. Wrong guesses count against the newest code; after five, it's spent. */
async function checkCode(email: string, code: string) {
  const [row] = await db
    .select()
    .from(emailCodes)
    .where(and(eq(emailCodes.email, email), gt(emailCodes.expiresAt, new Date())))
    .orderBy(desc(emailCodes.createdAt))
    .limit(1);
  if (!row || row.attempts >= MAX_TRIES) throw new HTTPException(400, { message: 'That code has expired. Ask for a new one.' });
  if (!safeEqual(row.codeHash, hash(`${email}:${code.replace(/\s/g, '')}`))) {
    await db.update(emailCodes).set({ attempts: row.attempts + 1 }).where(eq(emailCodes.id, row.id));
    throw new HTTPException(400, { message: 'That code doesn’t match. Check the email and try again.' });
  }
  await db.delete(emailCodes).where(eq(emailCodes.email, email));
}

/** One way in for everyone: enter your email, get a code. New addresses become new accounts. */
auth.post('/email/start', async (c) => {
  const email = emailSchema.safeParse((await c.req.json().catch(() => ({}))).email);
  if (!email.success) return c.json({ error: 'That email doesn’t look quite right.' }, 400);
  if (!ipAllowed(c)) return c.json({ error: 'That’s a lot of codes. Try again in a little while.' }, 429);
  await sendCode(email.data);
  return c.json({ ok: true });
});

auth.post('/email/verify', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { email?: string; code?: string; tz?: string };
  const email = emailSchema.safeParse(body.email);
  if (!email.success || !body.code) return c.json({ error: 'Enter the 6-digit code from the email.' }, 400);
  await checkCode(email.data, String(body.code));
  let [u] = await db.select().from(users).where(eq(users.email, email.data));
  let isNew = false;
  if (!u) {
    if (!(await newAccountsAllowed()))
      return c.json({ error: 'So many people are signing up right now that new accounts are paused for a bit. Try again in an hour.' }, 503);
    const t = await onOneConnection((exec) => createUser(exec, migrationsFolder, email.data));
    // A fresh account gets the same starters everyone does (a Play list, and so on), and the time zone
    // of the device they signed up on.
    await withTenant(t, async () => {
      await seed();
      if (isTimeZone(body.tz)) await setSetting('tz', body.tz);
      await beginGettingStarted();
    });
    [u] = await db.select().from(users).where(eq(users.id, t.userId));
    isNew = true;
  }
  await startSession(c, u.id);
  return c.json({ ok: true, isNew });
});

/* ---------- Your account ---------- */

auth.get('/account', requireAuth, async (c) => {
  const me = currentTenant()!;
  const [u] = await db.select().from(users).where(eq(users.id, me.userId));
  const keys = await db
    .select({ id: credentials.id, label: credentials.label, createdAt: credentials.createdAt })
    .from(credentials)
    .where(eq(credentials.userId, me.userId));
  return c.json({ email: u?.email ?? null, isOwner: (await owner()).userId === me.userId, passkeys: keys, since: u?.createdAt });
});

/** Add or change your email: a code goes to the new address first, so it's really yours. */
auth.post('/account/email/start', requireAuth, async (c) => {
  const email = emailSchema.safeParse((await c.req.json().catch(() => ({}))).email);
  if (!email.success) return c.json({ error: 'That email doesn’t look quite right.' }, 400);
  const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, email.data));
  if (taken && taken.id !== currentTenant()!.userId) return c.json({ error: 'That email is already used by another account.' }, 409);
  if (!ipAllowed(c)) return c.json({ error: 'That’s a lot of codes. Try again in a little while.' }, 429);
  await sendCode(email.data);
  return c.json({ ok: true });
});

auth.post('/account/email/verify', requireAuth, async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { email?: string; code?: string };
  const email = emailSchema.safeParse(body.email);
  if (!email.success || !body.code) return c.json({ error: 'Enter the 6-digit code from the email.' }, 400);
  await checkCode(email.data, String(body.code));
  const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, email.data));
  if (taken && taken.id !== currentTenant()!.userId) return c.json({ error: 'That email is already used by another account.' }, 409);
  await db.update(users).set({ email: email.data }).where(eq(users.id, currentTenant()!.userId));
  return c.json({ ok: true, email: email.data });
});

auth.delete('/passkeys/:id', requireAuth, async (c) => {
  await db.delete(credentials).where(and(eq(credentials.id, c.req.param('id')), eq(credentials.userId, currentTenant()!.userId)));
  return c.json({ ok: true });
});

/** Where this account is signed in: each sign-in, named from its browser, newest use first. */
auth.get('/devices', requireAuth, async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  const mine = token ? hash(token) : null;
  const me = currentTenant()!;
  const rows = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.userId, me.userId), gt(sessions.expiresAt, new Date())));
  const list = rows
    .map((r) => ({
      id: r.tokenHash.slice(0, 16),
      name: deviceFromAgent(r.userAgent),
      kind: deviceKind(r.userAgent),
      signedIn: r.createdAt.toISOString(),
      lastSeen: (r.lastSeenAt ?? r.createdAt).toISOString(),
      current: r.tokenHash === mine,
    }))
    .sort((a, b) => Number(b.current) - Number(a.current) || b.lastSeen.localeCompare(a.lastSeen));
  return c.json({ devices: list });
});

/** Signs out one device. Not this one: Sign out does that. */
auth.delete('/devices/:id', requireAuth, async (c) => {
  const id = c.req.param('id');
  if (!/^[A-Za-z0-9_-]{16}$/.test(id)) return c.json({ error: 'Not found' }, 404);
  const token = getCookie(c, SESSION_COOKIE);
  const me = currentTenant()!;
  const rows = await db.select({ tokenHash: sessions.tokenHash }).from(sessions).where(eq(sessions.userId, me.userId));
  const hit = rows.find((r) => r.tokenHash.startsWith(id) && (!token || r.tokenHash !== hash(token)));
  if (!hit) return c.json({ error: 'Not found' }, 404);
  await db.delete(sessions).where(eq(sessions.tokenHash, hit.tokenHash));
  return c.json({ ok: true });
});

/** A plain name for a browser, like “iPhone, Safari” or “Windows, Chrome.” */
export function deviceFromAgent(ua: string | null) {
  if (!ua) return 'A device from before this list';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : 'A computer';
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'a browser';
  return `${os}, ${br}`;
}
const deviceKind = (ua: string | null) => (!ua ? 'other' : /iPhone|Android.*Mobile/.test(ua) ? 'phone' : /iPad|Android/.test(ua) ? 'tablet' : 'computer');

/** Signs out every device but this one. */
auth.post('/sign-out-others', requireAuth, async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  const me = currentTenant()!;
  await db
    .delete(sessions)
    .where(and(eq(sessions.userId, me.userId), token ? ne(sessions.tokenHash, hash(token)) : undefined));
  return c.json({ ok: true });
});

/**
 * Deletes the account and everything in it, for good. Typing your email confirms it. The owner's account
 * can't be deleted from here, since the whole app depends on it.
 */
auth.post('/account/delete', requireAuth, async (c) => {
  const me = currentTenant()!;
  if ((await owner()).userId === me.userId) return c.json({ error: 'The owner’s account can’t be deleted here.' }, 400);
  const [u] = await db.select().from(users).where(eq(users.id, me.userId));
  const typed = String((await c.req.json().catch(() => ({}))).confirm ?? '').trim().toLowerCase();
  if (!u?.email || typed !== u.email) return c.json({ error: 'Type your email exactly to confirm.' }, 400);
  await cancelBillingForDeletion();
  await db.delete(sessions).where(eq(sessions.userId, me.userId));
  await db.delete(credentials).where(eq(credentials.userId, me.userId));
  await db.delete(users).where(eq(users.id, me.userId));
  // Their schema goes last, after this request's own connection is done with it.
  setTimeout(() => void onOneConnection((exec) => dropSchema(exec, me.schema)).catch((e) => console.error('drop schema failed', e)), 50);
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ ok: true });
});
