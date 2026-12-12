import { Hono } from 'hono';
import { getSetting, setSetting } from '../lib/settings.js';

/**
 * Doin' More, the supporter plan. This file keeps track of which plan you're on; paying for one comes later (Stripe).
 *
 * - free: the whole core app, always.
 * - trial: 14 days of everything, started with one tap and no card. When it ends it simply ends.
 * - plus: a monthly or yearly supporter (set by Stripe checkout, see billing.ts).
 * - lifetime: paid once.
 *
 * Nothing is locked behind a plan yet (`GATED` is empty), so turning this on changes nothing you can already do.
 */
export type Plan = {
  tier: 'free' | 'trial' | 'plus' | 'lifetime';
  /** When a trial or a paid period ends (ISO). */
  until?: string;
  /** Whether you've already used your free trial. */
  trialUsed?: boolean;
  /** For plus: monthly or yearly, and the yearly amount you chose. */
  billing?: 'month' | 'year';
  amount?: number;
  /** For plus: whether it renews at the end of the period (false once canceled in Stripe's portal). */
  renews?: boolean;
  /** For plus: Stripe couldn't take the last payment and is retrying. */
  pastDue?: boolean;
};

export const TRIAL_DAYS = 14;

export async function currentPlan(now = new Date()): Promise<Plan & { active: boolean; daysLeft: number | null }> {
  const p = await getSetting<Plan>('plan', { tier: 'free' });
  const ends = p.until ? new Date(p.until) : null;
  // A paid period gets a few days' grace, so a renewal that Stripe is still confirming never switches anything off.
  const grace = p.tier === 'plus' ? 3 * 86_400_000 : 0;
  const lapsed = (p.tier === 'trial' || p.tier === 'plus') && ends !== null && ends.getTime() + grace <= now.getTime();
  const plan: Plan = lapsed ? { tier: 'free', trialUsed: p.trialUsed || p.tier === 'trial' } : p;
  if (lapsed) await setSetting('plan', plan);
  const active = plan.tier !== 'free';
  const daysLeft = plan.until && active ? Math.max(0, Math.ceil((new Date(plan.until).getTime() - now.getTime()) / 86_400_000)) : null;
  return { ...plan, active, daysLeft };
}

/** True when this feature is open to you: everything is, until a feature is listed in GATED. */
const GATED = new Set<string>([]);
export async function canUse(feature: string) {
  return !GATED.has(feature) || (await currentPlan()).active;
}

export const planApi = new Hono();

planApi.get('/plan', async (c) => c.json(await currentPlan()));

/** One tap, no card: 14 days of everything. Only once. */
planApi.post('/plan/trial', async (c) => {
  const p = await currentPlan();
  if (p.active) return c.json(p);
  if (p.trialUsed) return c.json({ error: 'Your free trial has already been used. Thanks for trying it!' }, 400);
  await setSetting('plan', { tier: 'trial', until: new Date(Date.now() + TRIAL_DAYS * 86_400_000).toISOString(), trialUsed: true });
  return c.json(await currentPlan());
});

/** Ends a trial early, from the page, if you'd rather not keep it running. */
planApi.post('/plan/end-trial', async (c) => {
  const p = await currentPlan();
  if (p.tier === 'trial') await setSetting('plan', { tier: 'free', trialUsed: true });
  return c.json(await currentPlan());
});
