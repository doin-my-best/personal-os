import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import Stripe from 'stripe';
import { z } from 'zod';
import { getSetting, setSetting } from '../lib/settings.js';
import { type Plan, currentPlan } from './plan.js';
import { publicOrigin } from '../auth.js';
import { allTenants } from '../lib/accounts.js';
import { currentTenant, withTenant } from '../db/tenant.js';

/**
 * Paying for Doin' More, through Stripe.
 *
 * - Checkout: Stripe's own hosted page. The app posts a form, and the server answers with a redirect there.
 * - Webhook: Stripe tells us when a payment goes through, renews, fails, or is canceled. Each event is checked
 *   against its signature, and the subscription is fetched fresh from Stripe before anything is saved, so a late or
 *   repeated event can't leave the plan in the wrong state.
 * - Portal: Stripe's page for canceling or changing your card, one tap from Settings.
 *
 * All of it sleeps until STRIPE_SECRET_KEY is set in the server's secrets.
 */

/** Prices are found by these lookup keys, so the app never hard-codes a Stripe id. */
export const PRICE_KEYS = {
  month: 'doinmore_month',
  year: (amount: number) => `doinmore_year_${amount}`,
  life: 'doinmore_lifetime',
  lifeFounding: 'doinmore_lifetime_founding',
} as const;
export const YEAR_AMOUNTS = [24, 30, 36, 42, 48, 54, 60, 66, 72];
/** Sales tax through Stripe Tax: off until the dashboard side is ready, then STRIPE_TAX=on in the server's secrets. */
export const taxOn = () => process.env.STRIPE_TAX === 'on';
/** While true, lifetime is offered at the founding price. */
export const FOUNDING = true;

type Billing = {
  customerId?: string;
  /** Whether customerId is from live or test mode. Older records are from testing. */
  customerMode?: 'live' | 'test';
  subscriptionId?: string;
  /** Checkout operations by their idempotency key, so a repeated tap reuses the same session. */
  ops?: Record<string, { sessionId?: string; url?: string; created: string }>;
};
const getBilling = () => getSetting<Billing>('billing', {});
const saveBilling = (b: Billing) => setSetting('billing', b);

/** When an account is deleted: stop its subscription at Stripe right away, so nobody is charged for an account that's gone. */
export async function cancelBillingForDeletion() {
  const s = stripe();
  const b = await getBilling();
  if (!s || !b.subscriptionId) return;
  await s.subscriptions.cancel(b.subscriptionId).catch((e) => console.error('cancel on delete failed', e));
}

let client: Stripe | null | undefined;
export function stripe(): Stripe | null {
  if (client === undefined) client = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;
  return client;
}
/** For tests: swap in a fake Stripe. */
export function setStripeForTests(fake: unknown) {
  client = fake as Stripe | null;
}


/** The customer for this app's account, made once and remembered. */
/** Live keys start sk_live_ or rk_live_; anything else is testing. */
export const stripeMode = (): 'live' | 'test' => (/^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY ?? '') ? 'live' : 'test');
/** The customer on file, if it belongs to the mode the keys are in now. A test customer means nothing to live Stripe. */
const currentCustomer = (b: Billing) => (b.customerId && (b.customerMode ?? 'test') === stripeMode() ? b.customerId : undefined);

async function customerId(s: Stripe) {
  const b = await getBilling();
  const have = currentCustomer(b);
  if (have) return have;
  const mode = stripeMode();
  const key = (await getSetting<string | null>('billing:customerKey', null)) ?? randomUUID();
  await setSetting('billing:customerKey', key);
  const c = await s.customers.create({ metadata: { app: 'doinmybest', account: currentTenant()?.userId ?? '' } }, { idempotencyKey: `customer-${mode}-${key}` });
  await saveBilling({ ...(await getBilling()), customerId: c.id, customerMode: mode });
  return c.id;
}

async function priceId(s: Stripe, lookup: string) {
  const r = await s.prices.list({ lookup_keys: [lookup], active: true, limit: 1 });
  if (!r.data[0]) throw new Error(`No Stripe price with lookup key ${lookup}`);
  return r.data[0].id;
}

/** Apply a subscription's current state (fetched fresh from Stripe) to the plan. */
export async function applySubscription(sub: Stripe.Subscription) {
  const b = await getBilling();
  if (b.subscriptionId && b.subscriptionId !== sub.id && sub.status !== 'active' && sub.status !== 'trialing') return;
  const item = sub.items.data[0];
  const end = (item as unknown as { current_period_end?: number })?.current_period_end ?? (sub as unknown as { current_period_end?: number }).current_period_end;
  const interval = item?.price.recurring?.interval === 'year' ? 'year' : 'month';
  const amount = (item?.price.unit_amount ?? 0) / 100;
  const now = await currentPlan();
  if (now.tier === 'lifetime') return; // Lifetime outranks a subscription.
  const live = sub.status === 'active' || sub.status === 'past_due';
  // Canceling in Stripe's portal sets an end date (cancel_at) on newer accounts, or the older
  // "cancel at period end" flag. Either way it won't renew, and it ends on that date.
  const cancelAt = (sub as unknown as { cancel_at?: number | null }).cancel_at ?? null;
  const ending = !!sub.cancel_at_period_end || !!cancelAt;
  const stop = cancelAt && end ? Math.min(cancelAt, end) : (cancelAt ?? end);
  const next: Plan = live
    ? { tier: 'plus', until: stop ? new Date(stop * 1000).toISOString() : undefined, trialUsed: true, billing: interval, amount, renews: !ending, pastDue: sub.status === 'past_due' }
    : { tier: 'free', trialUsed: true };
  await setSetting('plan', next);
  await saveBilling({ ...b, subscriptionId: sub.id });
}

/** Lifetime is a one-time payment: only once Stripe says it's paid. */
async function applyLifetime(session: Stripe.Checkout.Session) {
  if (session.payment_status !== 'paid') return;
  await setSetting('plan', { tier: 'lifetime', trialUsed: true } satisfies Plan);
}

/** Handles one verified event. Exported for tests. */
export async function handleEvent(s: Stripe, event: Stripe.Event) {
  const seen = await getSetting<Record<string, string>>('billing:events', {});
  if (seen[event.id]) return 'duplicate';
  const b = await getBilling();
  const obj = event.data.object as { id: string; customer?: string | null; subscription?: string | null };
  // Only this app's customer.
  if (obj.customer && b.customerId && obj.customer !== b.customerId) return 'not ours';

  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const session = await s.checkout.sessions.retrieve(obj.id);
      if (session.mode === 'payment') await applyLifetime(session);
      else if (session.subscription) await applySubscription(await s.subscriptions.retrieve(String(session.subscription)));
      break;
    }
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const subId = (obj as { parent?: { subscription_details?: { subscription?: string } } }).parent?.subscription_details?.subscription ?? obj.subscription;
      if (subId) await applySubscription(await s.subscriptions.retrieve(String(subId)));
      break;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await applySubscription(await s.subscriptions.retrieve(obj.id));
      break;
    default:
      return 'ignored';
  }
  seen[event.id] = new Date().toISOString();
  const cutoff = Date.now() - 30 * 86_400_000;
  for (const [k, v] of Object.entries(seen)) if (new Date(v).getTime() < cutoff) delete seen[k];
  await setSetting('billing:events', seen);
  return 'applied';
}

/* ---------- public: Stripe's webhook ---------- */
export const stripeWebhook = new Hono();
stripeWebhook.post('/stripe/webhook', async (c) => {
  const s = stripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!s || !secret) return c.json({ error: 'Billing isn’t set up' }, 503);
  const raw = await c.req.text();
  let event: Stripe.Event;
  try {
    event = await s.webhooks.constructEventAsync(raw, c.req.header('stripe-signature') ?? '', secret);
  } catch {
    return c.json({ error: 'Bad signature' }, 400);
  }
  try {
    // Whose is it? The Stripe customer on the event belongs to exactly one account.
    const customer = (event.data.object as { customer?: string | null }).customer ?? null;
    let result = 'not ours';
    if (customer) {
      // The customer carries its account's id, so go straight there; look through everyone only if that
      // doesn't check out (an older customer, say).
      const tenants = await allTenants();
      const tagged = await Promise.resolve()
        .then(() => s.customers.retrieve(customer))
        .then((cu) => ('deleted' in cu && cu.deleted ? null : (cu as Stripe.Customer).metadata?.account || null))
        .catch(() => null);
      const first = tenants.find((t) => t.userId === tagged);
      const order = first ? [first, ...tenants.filter((t) => t !== first)] : tenants;
      for (const t of order) {
        const mine = await withTenant(t, async () => (await getBilling()).customerId === customer);
        if (mine) {
          result = await withTenant(t, () => handleEvent(s, event));
          break;
        }
      }
    } else result = 'ignored';
    return c.json({ ok: true, result });
  } catch (e) {
    console.error('stripe webhook failed:', (e as Error).message);
    return c.json({ error: 'Try again' }, 500); // Stripe retries.
  }
});

/* ---------- signed in: checkout and portal ---------- */
export const billingApi = new Hono();

billingApi.get('/billing', async (c) => {
  const b = await getBilling();
  return c.json({ ready: !!stripe(), founding: FOUNDING, yearAmounts: YEAR_AMOUNTS, hasCustomer: !!currentCustomer(b) });
});

const checkoutForm = z.object({
  plan: z.enum(['month', 'year', 'life']),
  amount: z.coerce.number().int().optional(),
  key: z.string().uuid(),
});

/** The browser posts a form here and is redirected to Stripe's checkout page. */
billingApi.post('/billing/checkout', async (c) => {
  const s = stripe();
  const back = `${publicOrigin(c)}/os/settings/more`;
  if (!s) return c.redirect(`${back}?checkout=unavailable`, 303);
  const form = checkoutForm.safeParse(await c.req.parseBody());
  if (!form.success) return c.redirect(`${back}?checkout=error`, 303);
  const { plan, key } = form.data;
  const amount = plan === 'year' ? (YEAR_AMOUNTS.includes(form.data.amount ?? 0) ? form.data.amount! : 36) : undefined;

  // A repeated tap (same key) goes to the same checkout page instead of making a new one.
  const b = await getBilling();
  const prior = b.ops?.[key];
  if (prior?.url) return c.redirect(prior.url, 303);
  await saveBilling({ ...b, ops: { ...(b.ops ?? {}), [key]: { created: new Date().toISOString() } } });

  try {
    const customer = await customerId(s);
    const lookup = plan === 'month' ? PRICE_KEYS.month : plan === 'year' ? PRICE_KEYS.year(amount!) : FOUNDING ? PRICE_KEYS.lifeFounding : PRICE_KEYS.life;
    const price = await priceId(s, lookup);
    const session = await s.checkout.sessions.create(
      {
        mode: plan === 'life' ? 'payment' : 'subscription',
        customer,
        line_items: [{ price, quantity: 1 }],
        success_url: `${back}?checkout=done`,
        cancel_url: `${back}?checkout=canceled`,
        client_reference_id: currentTenant()?.userId ?? 'doinmybest',
        // Sales tax on top of the price, worked out by Stripe Tax from the billing address, once it's turned on
        // (STRIPE_TAX=on, after Stripe Tax is set up in the dashboard). The address is saved on the customer so
        // renewals are taxed the same way.
        ...(taxOn()
          ? { automatic_tax: { enabled: true }, billing_address_collection: 'auto' as const, customer_update: { address: 'auto' as const, name: 'auto' as const } }
          : {}),
        ...(plan === 'life' ? { invoice_creation: { enabled: true } } : {}),
      },
      { idempotencyKey: `checkout-${key}` },
    );
    const now = await getBilling();
    await saveBilling({ ...now, ops: { ...(now.ops ?? {}), [key]: { sessionId: session.id, url: session.url ?? undefined, created: new Date().toISOString() } } });
    return c.redirect(session.url!, 303);
  } catch (e) {
    console.error('checkout failed:', (e as Error).message);
    return c.redirect(`${back}?checkout=error`, 303);
  }
});

/** One tap to Stripe's page for canceling or changing your card. */
billingApi.get('/billing/portal', async (c) => {
  const s = stripe();
  const back = `${publicOrigin(c)}/os/settings/more`;
  const b = await getBilling();
  const cust = currentCustomer(b);
  if (!s || !cust) return c.redirect(`${back}?portal=unavailable`, 303);
  try {
    const portal = await s.billingPortal.sessions.create({ customer: cust, return_url: back });
    return c.redirect(portal.url, 303);
  } catch (e) {
    console.error('portal failed:', (e as Error).message);
    return c.redirect(`${back}?portal=error`, 303);
  }
});

/** After checkout, the page asks Stripe directly for the latest, in case the webhook hasn't arrived yet. */
billingApi.post('/billing/refresh', async (c) => {
  const s = stripe();
  const b = await getBilling();
  if (s && currentCustomer(b)) {
    const subs = await s.subscriptions.list({ customer: currentCustomer(b)!, status: 'all', limit: 3 });
    const best = subs.data.find((x) => x.status === 'active' || x.status === 'past_due') ?? subs.data[0];
    if (best) await applySubscription(best);
    const recent = Object.values(b.ops ?? {}).filter((o) => o.sessionId);
    for (const o of recent.slice(-3)) {
      const session = await s.checkout.sessions.retrieve(o.sessionId!);
      if (session.mode === 'payment') await applyLifetime(session);
    }
  }
  return c.json(await currentPlan());
});
