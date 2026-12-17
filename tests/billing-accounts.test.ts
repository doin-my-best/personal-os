import assert from 'node:assert/strict';
import { test } from 'node:test';
import Stripe from 'stripe';
import { eq } from 'drizzle-orm';

process.env.PGLITE_MEMORY = '1';
process.env.NO_LISTEN = '1';
process.env.NODE_ENV = 'test';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_accounts';
delete process.env.DEV_AUTH_BYPASS;

const { app } = await import('../server/index.js');
const billing = await import('../server/api/billing.js');
const { shared } = await import('../server/db/client.js');
const { users } = await import('../server/db/schema.js');
const { withTenant } = await import('../server/db/tenant.js');
const { asOwner } = await import('../server/lib/accounts.js');
const { getSetting, setSetting } = await import('../server/lib/settings.js');
const { outbox } = await import('../server/lib/mail.js');

const real = new Stripe('sk_test_fake');
const later = Math.floor(Date.now() / 1000) + 30 * 86400;
const subs = new Map<string, any>();
const custAccount = new Map<string, string>();
billing.setStripeForTests({
  webhooks: real.webhooks,
  customers: { retrieve: async (id: string) => ({ id, metadata: { account: custAccount.get(id) ?? '' } }) },
  subscriptions: { retrieve: async (id: string) => subs.get(id) },
});
const setSub = (id: string, customer: string, status: string) =>
  subs.set(id, { id, status, customer, cancel_at_period_end: false, items: { data: [{ current_period_end: later, price: { unit_amount: 400, recurring: { interval: 'month' } } }] } });

async function deliver(event: object) {
  const payload = JSON.stringify(event);
  const header = await real.webhooks.generateTestHeaderStringAsync({ payload, secret: 'whsec_accounts' });
  const r = await app.request('/api/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': header } });
  return { status: r.status, result: ((await r.json()) as any).result };
}

async function guest() {
  const email = `payer${Math.floor(Math.random() * 1e6)}@example.com`;
  await app.request('/api/auth/email/start', { method: 'POST', body: JSON.stringify({ email }), headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.3.0.1' } });
  const code = /\b(\d{6})\b/.exec([...outbox].reverse().find((m) => m.to === email)!.text)![1];
  await app.request('/api/auth/email/verify', { method: 'POST', body: JSON.stringify({ email, code }), headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.3.0.1' } });
  const [u] = await shared.select().from(users).where(eq(users.email, email));
  return { userId: u.id, schema: u.schema };
}

test('a payment lands on the account that made it, never the owner’s; replays and strangers change nothing', async () => {
  const b = await guest();
  await asOwner(async () => {
    await setSetting('billing', { customerId: 'cus_owner' });
    await setSetting('plan', { tier: 'free', trialUsed: true });
  });
  await withTenant(b, async () => {
    await setSetting('billing', { customerId: 'cus_b' });
    await setSetting('plan', { tier: 'free', trialUsed: true });
  });
  custAccount.set('cus_b', b.userId);
  setSub('sub_b', 'cus_b', 'active');

  const event = { id: 'evt_b1', type: 'customer.subscription.created', data: { object: { id: 'sub_b', customer: 'cus_b' } } };
  assert.deepEqual(await deliver(event), { status: 200, result: 'applied' });
  assert.equal((await withTenant(b, () => getSetting<any>('plan', {}))).tier, 'plus');
  assert.equal((await asOwner(() => getSetting<any>('plan', {}))).tier, 'free');

  // Stripe sends it again: nothing more happens.
  assert.equal((await deliver(event)).result, 'duplicate');

  // A customer that's nobody's here is ignored, and nobody's plan moves.
  setSub('sub_x', 'cus_stranger', 'active');
  assert.equal((await deliver({ id: 'evt_x', type: 'customer.subscription.created', data: { object: { id: 'sub_x', customer: 'cus_stranger' } } })).result, 'not ours');
  assert.equal((await asOwner(() => getSetting<any>('plan', {}))).tier, 'free');

  // An older customer without the account tag is still found by looking through everyone.
  custAccount.delete('cus_b');
  setSub('sub_b', 'cus_b', 'canceled');
  assert.equal((await deliver({ id: 'evt_b2', type: 'customer.subscription.deleted', data: { object: { id: 'sub_b', customer: 'cus_b' } } })).result, 'applied');
  assert.equal((await withTenant(b, () => getSetting<any>('plan', {}))).tier, 'free');

  // Events Stripe sends that the app doesn't use are acknowledged and ignored.
  assert.equal((await deliver({ id: 'evt_misc', type: 'customer.updated', data: { object: { id: 'cus_b', customer: 'cus_b' } } })).result, 'ignored');
});

test('without a valid signature, nothing is touched', async () => {
  const payload = JSON.stringify({ id: 'evt_forged', type: 'customer.subscription.created', data: { object: { id: 'sub_b', customer: 'cus_b' } } });
  const r = await app.request('/api/stripe/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': 't=1,v1=forged' } });
  assert.equal(r.status, 400);
});
