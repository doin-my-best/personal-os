import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, BASE, useApi } from '../api';
import { Icon, type IconName } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { useUI } from '../ui';

/**
 * Doin' More: the supporter plan. Says plainly what's included now, what's coming, what stays free, where the
 * money goes, and what we promise. A free trial starts with one tap and no card. Paying goes through Stripe's own
 * checkout page, and canceling or changing your card goes through Stripe's portal.
 */
type Plan = {
  tier: 'free' | 'trial' | 'plus' | 'lifetime';
  until?: string;
  trialUsed?: boolean;
  billing?: 'month' | 'year';
  amount?: number;
  renews?: boolean;
  pastDue?: boolean;
  active: boolean;
  daysLeft: number | null;
};
type BillingInfo = { ready: boolean; founding: boolean; hasCustomer: boolean };
const RETURN_NOTES: Record<string, string> = {
  done: 'Thank you! Your plan is on.',
  canceled: 'No charge. Maybe another time.',
  unavailable: 'Checkout isn’t switched on yet. The free trial has everything for now.',
  error: 'Checkout didn’t open. Please try again in a moment.',
};

type Feature = [IconName, string, string];
const NOW: {
  title: string;
  color: string;
  icon: IconName;
  note?: string;
  soon?: string;
  items: Feature[];
}[] = [
  {
    title: 'Make it yours',
    color: '#7A4FB5',
    icon: 'palette',
    items: [
      ['palette', 'Theme maker and any accent color', 'Build your own look, down to the exact color'],
      ['star', 'Supporter theme pack', 'Ember, Lagoon, Orchard, and Velvet, apart from the Collection'],
      ['phone', 'App icons', 'Seven more colorways for your Home Screen'],
      ['headphones', 'Sound packs', 'Chime, marimba, bubble, pluck, and kalimba'],
      ['check', 'More finish moments', 'Sparkle, Stamp, Wave, and Firework, each with its own buzz'],
    ],
  },
  {
    title: 'Reminders, even when the app is closed',
    color: '#2F7D32',
    icon: 'bell',
    note: 'Your phone won’t let a closed app wake itself up. A notification has to arrive from somewhere else, so a small server keeps an eye on your day around the clock and taps your phone at the right moment. Keeping that server running is the main thing Doin’ More pays for.',
    items: [
      ['bell', 'Event and task reminders', 'Right on time, or 5, 10, or 30 minutes before'],
      ['sun', 'Daybreak nudge', 'A morning tap on the shoulder to plan your day'],
      ['sparkle', 'Recap nudge', 'Sunday evening, when your week is ready to look back on'],
      ['clock', 'Quiet hours', 'Nothing comes through while you rest'],
    ],
  },
  {
    title: 'Your other tools, connected',
    color: '#3E5FCB',
    icon: 'calendar',
    items: [
      ['calendar', 'Connected calendars', 'Google, Outlook, and iCloud, alongside your own events'],
      ['cloudSun', 'Weather on Today', 'Your town’s forecast, right where you plan'],
      ['backup', 'Automatic backups', 'A copy of everything in your own GitHub, every day'],
    ],
  },
];
const NEXT: Feature[] = [
  ['pen', 'Type it how you’d say it', '“Dentist Tuesday 3pm” becomes an event at the right time'],
  ['sync', 'Note history', 'Go back to any earlier version of a note'],
  ['download', 'Photos and files in notes', 'Snap a whiteboard or attach a PDF'],
  ['calendar', 'Two-way calendar sync', 'Add or move events here and they update there'],
  ['inbox', 'Email to inbox', 'Forward an email and it becomes a task'],
  ['people', 'Shared lists', 'Grocery and hobby lists you edit together, live'],
];
const FREE = [
  'Today and your day line',
  'Tasks, start and due dates',
  'Catch up',
  'Notes and daily notes',
  'Your own calendar events',
  'Habits, hobbies, and people',
  'Every Collection unlock',
  'All Experience settings',
  'Choosing your tabs',
  'Export everything, anytime',
  'Every device, synced',
];
const COSTS: [string, string, string, number][] = [
  ['#2F7D32', 'Always-on server', 'Sends reminders while the app is closed', 34],
  ['#3E5FCB', 'Connections', 'Calendar, weather, and backup services', 18],
  ['#C08A1E', 'Storage', 'Your notes, and soon photos and history', 12],
  ['#7A4FB5', 'Payment fees', 'The card processor’s cut', 6],
  ['#1F6F68', 'Building it', 'Time to make new things and fix old ones', 30],
];
const PROMISES: Feature[] = [
  ['lock', 'No card to try', 'After 14 days you’re back on the free plan, unless you choose to stay.'],
  ['bell', 'A reminder before you’re charged', '3 days before every renewal, so it’s never a surprise.'],
  ['check', 'Cancel in one tap', 'Right here in Settings. No emails, no hoops.'],
  ['heart', 'Nothing taken away', 'Stop paying and your tasks, notes, and earned themes all stay. Only the extras pause.'],
  ['x', 'No ads, no selling data', 'Not now, not ever. You’re the customer, not the product.'],
];
const FAQ: [string, string][] = [
  [
    'Why not make everything free?',
    'Some things cost money every hour they run, like the server that sends reminders at 6 AM, and calendar and weather services. Doin’ More pays for those, so the free app can stay free.',
  ],
  ['Why not make everything paid?', 'Planning your day shouldn’t depend on your budget. The core of the app is yours, free, for good.'],
  ['Can I buy the Collection themes?', 'No. Those are earned by doing your best, and that’s what makes them feel good. Supporters get a separate pack of their own.'],
  ['What does “pay what feels right” mean?', 'Pick any yearly amount from $24 to $72. You get exactly the same features at any amount.'],
  ['What does lifetime cover?', 'Everything in Doin’ More for as long as the app runs, including what’s added later. If it ever shuts down, you get at least 30 days’ notice and a full export of everything you made.'],
];

export function DoinMorePage() {
  const ui = useUI();
  const { data: plan, refetch } = useApi<Plan>('/api/plan', ['plan']);
  const [billing, setBilling] = useState<'year' | 'month' | 'life'>('year');
  const [amount, setAmount] = useState(36);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const toggle = (i: number) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });

  const startTrial = async () => {
    try {
      await api('/api/plan/trial', { method: 'POST' });
      await refetch();
      ui.toast('Enjoy Doin’ More. We’ll let you know before it ends.');
    } catch (e) {
      ui.toast((e as Error).message);
    }
  };
  const { data: info } = useApi<BillingInfo>('/api/billing', ['billing']);
  const [params, setParams] = useSearchParams();
  // A fresh key for each choice, so a double tap reuses one checkout page instead of opening two.
  const checkoutKey = useMemo(() => crypto.randomUUID(), [billing, amount]);

  // Back from Stripe: ask it directly for the latest, in case its message to us hasn't landed yet.
  useEffect(() => {
    const back = params.get('checkout') ?? params.get('portal');
    if (!back) return;
    setParams({}, { replace: true });
    void (async () => {
      if (back === 'done' || params.has('portal')) await api('/api/billing/refresh', { method: 'POST' }).catch(() => null);
      await refetch();
      if (params.has('checkout')) ui.toast(RETURN_NOTES[back] ?? RETURN_NOTES.error);
      else if (back !== 'done' && back !== '') ui.toast('Couldn’t open the billing page. Please try again.');
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A subscriber opening this page gets a quiet check with Stripe, so a change made there (like canceling)
  // always shows here, even if Stripe's own note to us went astray.
  const checked = useRef(false);
  useEffect(() => {
    if (checked.current || plan?.tier !== 'plus' || params.has('portal') || params.has('checkout')) return;
    checked.current = true;
    void api('/api/billing/refresh', { method: 'POST' })
      .then(() => refetch())
      .catch(() => {});
  }, [plan?.tier, params, refetch]);
  const paid = plan?.tier === 'plus' || plan?.tier === 'lifetime';
  const until = plan?.until
    ? new Date(plan.until).toLocaleDateString(undefined, {
        month: 'long',
        day: 'numeric',
      })
    : '';

  return (
    <div className="page narrow settings-tier more-page" style={{ '--group': '#2F7D32' } as React.CSSProperties}>
      <PageHeader
        back={{ to: '/settings', label: 'Settings' }}
        title={
          <h1 className="title tier-title">
            <span className="tier-badge" aria-hidden="true">
              <Icon name="heart" size={20} />
            </span>
            Doin’ More
          </h1>
        }
      />
      <p className="more-lead">
        Doin’ My Best is free, and the heart of it always will be. <b>Doin’ More</b> is for the parts that cost real money to run, plus extras for people who want them. It’s also how you keep a small,
        independent app going.
      </p>

      <div className="more-hero">
        {plan?.active ? (
          <>
            <div className="more-k">
              {plan.tier === 'trial' ? `Free trial · ${plan.daysLeft} ${plan.daysLeft === 1 ? 'day' : 'days'} left` : plan.tier === 'lifetime' ? 'Founding supporter' : 'Supporter'}
            </div>
            <h3>{plan.tier === 'trial' ? 'You’re trying Doin’ More' : plan.tier === 'plus' && plan.renews === false ? 'Thanks for supporting us' : 'Thank you'}</h3>
            <p>
              {plan.tier === 'trial'
                ? `Everything below is yours until ${until}. After that you’re back on the free plan, unless you pick one.`
                : plan.tier === 'plus' && plan.pastDue
                  ? 'Your last payment didn’t go through. Stripe will try again, or you can update your card below.'
                  : plan.tier === 'plus' && plan.renews === false
                    ? `You’ve canceled, so your plan won’t renew. Everything below stays on until ${until}, then you’re back on the free plan with everything you made.`
                    : plan.tier === 'plus'
                      ? `$${plan.amount} a ${plan.billing === 'year' ? 'year' : 'month'}, renewing ${until}. You’re keeping Doin’ My Best going for everyone.`
                      : 'You’re keeping Doin’ My Best going for everyone.'}
            </p>
            {plan.tier === 'plus' && plan.renews === false && !plan.pastDue && (
              <a className="more-hero-link" href={`${BASE}/api/billing/portal`}>
                Changed your mind? Keep my plan going
              </a>
            )}
          </>
        ) : (
          <>
            <div className="more-k">Try it free for 14 days</div>
            <h3>No card needed</h3>
            <p>Try everything below. When the 14 days are up, you’re back on the free plan with everything you made, and you’re never charged unless you choose a plan.</p>
          </>
        )}
        <svg viewBox="0 0 120 80" aria-hidden="true">
          <circle cx="92" cy="22" r="12" fill="rgba(240,190,90,.35)" />
          <path d="M0 76 L34 40 L52 58 L70 34 L120 76Z" fill="color-mix(in srgb, var(--accent) 10%, transparent)" stroke="var(--accent)" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M28 76 Q50 60 70 34" fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="1 4" strokeLinecap="round" />
          <path d="M70 34 V18 L80 21 L70 24" fill="var(--accent)" />
        </svg>
      </div>

      <h2 className="h2">Included</h2>
      <div className="more-groups">
        {NOW.map((g, i) => {
          const isOpen = open.has(i);
          return (
            <div key={g.title} className={`more-group${isOpen ? ' open' : ''}`} style={{ '--c': g.color } as React.CSSProperties}>
              <button type="button" aria-expanded={isOpen} onClick={() => toggle(i)}>
                <span className="more-gi">
                  <Icon name={g.icon} size={19} />
                </span>
                <span className="more-gt">
                  <b>{g.title}</b>
                  {g.soon && <em className="more-soon">{g.soon}</em>}
                  <span className="more-peek">
                    {isOpen
                      ? 'Tap to tuck away'
                      : `${g.items
                          .map((x, j) => (j ? x[1][0].toLowerCase() + x[1].slice(1) : x[1]))
                          .slice(0, 2)
                          .join(', ')}, and more`}
                  </span>
                </span>
                <span className="more-open">
                  <Icon name="chevron" size={16} className="more-chev" />
                </span>
              </button>
              <div className="more-body">
                <div>
                  {g.note && (
                    <p className="more-why">
                      <Icon name="sparkle" size={14} /> {g.note}
                    </p>
                  )}
                  <ul>
                    {g.items.map(([ic, t, sub]) => (
                      <li key={t}>
                        <Icon name={ic} size={17} />
                        <span>
                          <b>{t}</b>
                          <small>{sub}</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <h2 className="h2">What’s next</h2>
      <div className="more-card">
        <p className="more-note top">Supporters get each of these the day it lands, and help choose the order.</p>
        <ul className="more-next">
          {NEXT.map(([ic, t, s]) => (
            <li key={t}>
              <Icon name={ic} size={17} />
              <span>
                <b>{t}</b>
                <small>{s}</small>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <h2 className="h2">Free, always</h2>
      <div className="more-card">
        <div className="more-free">
          {FREE.map((f) => (
            <div key={f}>
              <Icon name="check" size={15} />
              {f}
            </div>
          ))}
        </div>
        <p className="more-note">Everything in the Collection stays earned, never bought. Experience settings, export, and your data are never behind a price.</p>
      </div>

      <h2 className="h2">Where the money goes</h2>
      <div className="more-card">
        <div className="more-bar">
          {COSTS.map(([c, t, , v]) => (
            <span key={t} style={{ width: `${v}%`, background: c }} />
          ))}
        </div>
        {COSTS.map(([c, t, s, v]) => (
          <div key={t} className="more-cost">
            <i style={{ background: c }} />
            <span>
              <b>{t}</b> · {s}
            </span>
            <em>{v}%</em>
          </div>
        ))}
        <p className="more-note">Rough share of each dollar. Once costs are covered, the rest goes to building new things.</p>
      </div>

      {paid ? (
        <>
          {plan?.tier === 'plus' && (
            <a className="more-cta" href={`${BASE}/api/billing/portal`}>
              <Icon name="wallet" size={17} /> {plan.pastDue ? 'Update my card' : 'Manage or cancel'}
            </a>
          )}
          <p className="more-fine">
            {plan?.tier === 'plus'
              ? 'Cancel, change your card, or see receipts on Stripe’s secure page. Canceling takes one tap.'
              : 'Paid once, yours for good. Thank you for being a founding supporter.'}
          </p>
        </>
      ) : (
        <>
          <h2 className="h2">Pick what works</h2>
          {/* One list of three plans. Paying what feels right is a choice inside Yearly, not a fourth plan. */}
          <div className="more-plans list" role="radiogroup" aria-label="Plan">
            {(
              [
                ['month', 'Monthly', '$4', 'a month', 'Cancel anytime'],
                ['year', 'Yearly', `$${amount}`, 'a year', amount === 36 ? 'About $3 a month' : 'Your price, same features'],
                ['life', 'Lifetime', info?.founding === false ? '$99' : '$79', 'once', info?.founding === false ? 'Everything, for as long as the app runs' : 'Founding price, usually $99'],
              ] as const
            ).map(([id, n, p, u, sub]) => (
              <div key={id} className={`more-plan-row${billing === id ? ' on' : ''}`}>
                <button type="button" role="radio" aria-checked={billing === id} className="more-plan-pick" onClick={() => setBilling(id)}>
                  <Icon name={billing === id ? 'check' : 'minus'} size={15} stroke={2.2} className="more-plan-mark" />
                  <span className="more-plan-text">
                    <span className="n">
                      {n}
                      {id === 'year' && <span className="more-tag">Best value</span>}
                    </span>
                    <span className="s">{sub}</span>
                  </span>
                  <span className="p">
                    {p} <small>{u}</small>
                  </span>
                </button>
                {id === 'year' && billing === 'year' && (
                  <div className="more-slider">
                    <div>
                      <span>Pay what feels right, $24 to $72</span>
                      <b>${amount}</b>
                    </div>
                    <input type="range" min={24} max={72} step={6} value={amount} onChange={(e) => setAmount(Number(e.target.value))} aria-label="Yearly amount" />
                    <small>
                      {amount < 36
                        ? 'Thank you. Same features, at a price that works for you.'
                        : amount === 36
                          ? 'The usual yearly price. Same features at any amount.'
                          : 'Thank you for helping keep it going for everyone.'}
                    </small>
                  </div>
                )}
                {id === 'life' && billing === 'life' && (
                  <p className="more-plan-note small muted">
                    Everything in Doin’ More while the app runs, including what’s added later. If it ever shuts down, you get at least 30 days’ notice and a full export.
                  </p>
                )}
              </div>
            ))}
          </div>
          {!plan?.active && !plan?.trialUsed ? (
            <button type="button" className="more-cta" onClick={startTrial}>
              <Icon name="sparkle" size={17} /> Start 14 free days
            </button>
          ) : (
            <form method="post" action={`${BASE}/api/billing/checkout`} className="more-form">
              <input type="hidden" name="plan" value={billing} />
              <input type="hidden" name="amount" value={amount} />
              <input type="hidden" name="key" value={checkoutKey} />
              <button type="submit" className="more-cta">
                <Icon name="heart" size={17} /> {billing === 'life' ? 'Become a founding supporter' : 'Become a supporter'}
              </button>
            </form>
          )}
          <p className="more-fine more-tax">Prices are before sales tax, which is added at checkout where it applies.</p>
          <p className="more-fine">
            {!plan?.active && !plan?.trialUsed
              ? 'No card. You’re never charged unless you pick a plan.'
              : billing === 'life'
                ? 'One payment, yours for good. Founding price for early supporters.'
                : billing === 'month'
                  ? '$4 a month. We’ll remind you 3 days before each renewal.'
                  : `$${amount} a year. We’ll remind you 3 days before each renewal.`}
          </p>
          {plan?.tier === 'trial' && (
            <button
              type="button"
              className="more-end"
              onClick={async () => {
                await api('/api/plan/end-trial', { method: 'POST' });
                await refetch();
              }}
            >
              End my trial now
            </button>
          )}
        </>
      )}

      <h2 className="h2">Our promises</h2>
      <div className="more-card more-promises">
        {PROMISES.map(([ic, t, s]) => (
          <div key={t}>
            <span className="more-pi">
              <Icon name={ic} size={16} />
            </span>
            <span>
              <b>{t}</b>
              {s}
            </span>
          </div>
        ))}
      </div>

      <h2 className="h2">Questions</h2>
      <div className="more-card more-faq">
        {FAQ.map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </div>
  );
}
