import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { and, eq, gt, lt } from 'drizzle-orm';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { shared as db } from './db/client.js';
import { challenges, credentials, sessions, users } from './db/schema.js';
import { type Tenant, currentTenant, withTenant } from './db/tenant.js';
import { getCaptureToken } from './lib/settings.js';
import { allTenants, owner } from './lib/accounts.js';
import { markDirty } from './export/vault.js';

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
  await db.insert(sessions).values({ tokenHash: hash(token), expiresAt, userId });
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
  return row ?? null;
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
  if (t)
    return withTenant(t, async () => {
      await next();
      await afterChange(c);
    });
  const header = c.req.header('authorization') ?? '';
  const given = header.replace(/^Bearer\s+/i, '');
  if (given) {
    for (const p of await allTenants()) {
      const token = await withTenant(p, () => getCaptureToken());
      if (safeEqual(given, token))
        return withTenant(p, async () => {
          await next();
          await afterChange(c);
        });
    }
  }
  return c.json({ error: 'Not signed in' }, 401);
};

export const auth = new Hono();

auth.get('/state', async (c) => {
  const [anyCred] = await db.select({ id: credentials.id }).from(credentials).limit(1);
  return c.json({ registered: !!anyCred, authed: await isAuthed(c), setupCodeConfigured: !!process.env.SETUP_CODE });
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
    rpName: 'Personal OS',
    rpID,
    userName: process.env.OWNER_NAME || 'Steven',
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
