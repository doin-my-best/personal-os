import assert from 'node:assert/strict';
import { test } from 'node:test';
import Stripe from 'stripe';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.DEV_AUTH_BYPASS = '1';
process.env.NODE_ENV = 'test';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';

const { app } = await import('../server/index.js');
const billing = await import('../server/api/billing.js');
const { setSetting, getSetting } = await import('../server/lib/settings.js');

/** A stand-in for Stripe that keeps its own subscriptions and counts calls. */
const real = new Stripe('sk_test_fake');
const subs = new Map<string, any>();
const sessions = new Map<string, any>();
const calls = { customers: 0, sessions: 0 };
const sub = (id: string, status: string, end: number, amount = 3600, interval = 'year', cancel = false) =>
  subs.set(id, { id, status, cancel_at_period_end: cancel, customer: 'cus_1', items: { data: [{ current_period_end: end, price: { unit_amount: amount, recurring: { interval } } }] } });
const fake = {
  webhooks: real.webhooks,
  customers: { create: async () => (calls.customers++, { id: 'cus_1' }) },
  prices: { list: async ({ lookup_keys }: any) => ({ data: [{ id: `price_${lookup_keys[0]}` }] }) },
  checkout: {
    sessions: {
      create: async (p: any) => {
        calls.sessions++;
        const s = { id: `cs_${calls.sessions}`, url: `https://checkout.stripe.test/${calls.sessions}`, mode: p.mode, payment_status: 'unpaid', subscription: null, customer: 'cus_1' };
        sessions.set(s.id, s);
        return s;
      },
      retrieve: async (id: string) => sessions.get(id),
    },
  },
  subscriptions: { retrieve: async (id: string) => subs.get(id), list: async () => ({ data: [...subs.values()] }) },
  billingPortal: { sessions: { create: async () => ({ url: 'https://billing.stripe.test/p' }) } },
};
billing.setStripeForTests(fake);

const later = Math.floor(Date.now() / 1000) + 300 * 86400;
const ev = (id: string, type: string, object: any) => ({ id, type, data: { object } }) as any;

async function post(path: string, form: Record<string, string>) {
  return app.request(path, { method: 'POST', body: new URLSearchParams(form), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
}

test('checkout redirects to Stripe, and a repeated tap reuses the same page', async () => {
  const key = crypto.randomUUID();
  const a = await post('/api/billing/checkout', { plan: 'year', amount: '48', key });
  assert.equal(a.status, 303);
  assert.equal(a.headers.get('location'), 'https://checkout.stripe.test/1');
  const b = await post('/api/billing/checkout', { plan: 'year', amount: '48', key });
  assert.equal(b.headers.get('location'), 'https://checkout.stripe.test/1');
  assert.equal(calls.sessions, 1);
  assert.equal(calls.customers, 1);
  const bad = await post('/api/billing/checkout', { plan: 'nope', key });
  assert.match(bad.headers.get('location') ?? '', /checkout=error/);
});

test('a completed subscription turns the plan on; a duplicate event changes nothing', async () => {
  sub('sub_1', 'active', later, 4800);
  sessions.set('cs_sub', { id: 'cs_sub', mode: 'subscription', subscription: 'sub_1', customer: 'cus_1' });
  const e = ev('evt_1', 'checkout.session.completed', { id: 'cs_sub', customer: 'cus_1' });
  assert.equal(await billing.handleEvent(fake as any, e), 'applied');
  let plan = await getSetting<any>('plan', {});
  assert.equal(plan.tier, 'plus');
  assert.equal(plan.amount, 48);
  assert.equal(plan.renews, true);
  assert.equal(await billing.handleEvent(fake as any, e), 'duplicate');
});

test('an old event after a newer one still lands on what Stripe says now', async () => {
  sub('sub_1', 'active', later, 4800, 'year', true); // canceled in the portal: stays on, won't renew
  await billing.handleEvent(fake as any, ev('evt_new', 'customer.subscription.updated', { id: 'sub_1', customer: 'cus_1' }));
  await billing.handleEvent(fake as any, ev('evt_old', 'invoice.paid', { id: 'in_1', customer: 'cus_1', parent: { subscription_details: { subscription: 'sub_1' } } }));
  const plan = await getSetting<any>('plan', {});
  assert.equal(plan.tier, 'plus');
  assert.equal(plan.renews, false);
});

test('canceling with an end date (newer Stripe portals) shows as ending, on that date', async () => {
  sub('sub_1', 'active', later, 4800, 'year');
  (subs.get('sub_1') as any).cancel_at = later - 86_400;
  await billing.handleEvent(fake as any, ev('evt_cancel_at', 'customer.subscription.updated', { id: 'sub_1', customer: 'cus_1' }));
  const plan = await getSetting<any>('plan', {});
  assert.equal(plan.tier, 'plus');
  assert.equal(plan.renews, false);
  assert.equal(plan.until, new Date((later - 86_400) * 1000).toISOString());
});

test('a failed payment shows as past due; deletion turns it off; others’ customers are ignored', async () => {
  sub('sub_1', 'past_due', later, 4800);
  await billing.handleEvent(fake as any, ev('evt_f', 'invoice.payment_failed', { id: 'in_2', customer: 'cus_1', subscription: 'sub_1' }));
  assert.equal((await getSetting<any>('plan', {})).pastDue, true);
  assert.equal(await billing.handleEvent(fake as any, ev('evt_x', 'customer.subscription.deleted', { id: 'sub_9', customer: 'cus_other' })), 'not ours');
  sub('sub_1', 'canceled', later, 4800);
  await billing.handleEvent(fake as any, ev('evt_d', 'customer.subscription.deleted', { id: 'sub_1', customer: 'cus_1' }));
  const plan = await getSetting<any>('plan', {});
  assert.equal(plan.tier, 'free');
  assert.equal(plan.trialUsed, true);
});

test('lifetime turns on only once Stripe says it’s paid', async () => {
  sessions.set('cs_life', { id: 'cs_life', mode: 'payment', payment_status: 'unpaid', customer: 'cus_1' });
  await billing.handleEvent(fake as any, ev('evt_l1', 'checkout.session.completed', { id: 'cs_life', customer: 'cus_1' }));
  assert.equal((await getSetting<any>('plan', {})).tier, 'free');
  sessions.get('cs_life').payment_status = 'paid';
  await billing.handleEvent(fake as any, ev('evt_l2', 'checkout.session.async_payment_succeeded', { id: 'cs_life', customer: 'cus_1' }));
  assert.equal((await getSetting<any>('plan', {})).tier, 'lifetime');
  // A later subscription event can't knock lifetime down.
  sub('sub_1', 'canceled', later);
  await billing.handleEvent(fake as any, ev('evt_l3', 'customer.subscription.updated', { id: 'sub_1', customer: 'cus_1' }));
  assert.equal((await getSetting<any>('plan', {})).tier, 'lifetime');
  await setSetting('plan', { tier: 'free' });
});

test('the webhook checks Stripe’s signature', async () => {
  const payload = JSON.stringify({ id: 'evt_sig', type: 'ping.unknown', data: { object: { id: 'x' } } });
  const bad = await app.request('/api/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': 't=1,v1=nope' } });
  assert.equal(bad.status, 400);
  const header = await real.webhooks.generateTestHeaderStringAsync({ payload, secret: 'whsec_test' });
  const good = await app.request('/api/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': header } });
  assert.equal(good.status, 200);
  assert.equal(((await good.json()) as any).result, 'ignored');
});

test('the portal opens for a customer', async () => {
  const r = await app.request('/api/billing/portal');
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), 'https://billing.stripe.test/p');
});
