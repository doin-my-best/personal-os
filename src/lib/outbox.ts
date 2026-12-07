/**
 * The outbox: every change the app sends waits here, in order, until the server has it.
 *
 * Changes show on screen at once (see useAct), so a slow or missing connection should never lose one. Each
 * change is sent one after another, in the order it was made, so "add a task, then check it off" always
 * reaches the server in that order. If the network is the problem (offline, a dropped connection, or the
 * server briefly unavailable), the change stays put and is tried again with growing pauses, and again as soon
 * as the phone is back online or the app comes back to the front. Pending changes are kept on the device, so
 * closing the app doesn't lose them either.
 *
 * Only a real refusal (the server says no) or a change that has failed for a very long time gives up; the
 * caller then puts the screen back and says so.
 *
 * This module has no React and no window globals of its own: the app wires in the sender, the storage, and the
 * timers, which keeps it easy to test.
 */

export type OutboxEntry = {
  /** Order of sending; also how a caller waiting on this change finds it. */
  seq: number;
  path: string;
  method: string;
  body?: unknown;
  /** When the change was made (ms). */
  at: number;
  tries: number;
};

/** Why a send failed: try again later, or give up on this change. */
export type Verdict = 'retry' | 'fail' | 'pause';

export type OutboxDeps = {
  send: (e: OutboxEntry) => Promise<unknown>;
  /** Network trouble is 'retry'; the server refusing is 'fail'; signed out is 'pause' (wait for the next nudge). */
  classify: (err: unknown) => Verdict;
  load?: () => OutboxEntry[];
  save?: (entries: OutboxEntry[]) => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
  /** Called whenever the queue changes, for the "Saving…" hint and for refreshes that wait on it. */
  onChange?: () => void;
  /** A change the server refused or that failed for too long. */
  onGiveUp?: (e: OutboxEntry, err: unknown) => void;
  /** How long a change keeps retrying before giving up (ms). */
  maxAge?: number;
};

/** Pauses between retries: quick at first, then no more than half a minute apart. */
export const backoff = (tries: number) => Math.min(30_000, 1000 * 2 ** Math.max(0, tries - 1));

export function createOutbox(deps: OutboxDeps) {
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  const maxAge = deps.maxAge ?? 24 * 60 * 60_000;

  let queue: OutboxEntry[] = [];
  try {
    queue = (deps.load?.() ?? []).filter((e) => e && typeof e.path === 'string');
  } catch {
    queue = [];
  }
  let seq = queue.reduce((m, e) => Math.max(m, e.seq), 0);
  const waiters = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
  const drainWaiters = new Set<() => void>();
  let running = false;
  let timer: unknown = null;

  const changed = () => {
    try {
      deps.save?.(queue);
    } catch {
      // Storage full or unavailable: the change still goes out while the app is open.
    }
    deps.onChange?.();
    if (!queue.length) {
      for (const w of [...drainWaiters]) w();
      drainWaiters.clear();
    }
  };

  async function run() {
    if (running) return;
    running = true;
    try {
      while (queue.length) {
        const head = queue[0];
        try {
          const result = await deps.send(head);
          queue.shift();
          changed();
          waiters.get(head.seq)?.resolve(result);
          waiters.delete(head.seq);
        } catch (err) {
          const verdict = deps.classify(err);
          if (verdict === 'fail' || (verdict === 'retry' && now() - head.at > maxAge)) {
            queue.shift();
            changed();
            // Someone waiting on it hears about it (and puts the screen back); otherwise say so app-wide.
            if (!waiters.has(head.seq)) deps.onGiveUp?.(head, err);
            waiters.get(head.seq)?.reject(err);
            waiters.delete(head.seq);
            continue;
          }
          head.tries += 1;
          changed();
          if (verdict === 'retry') {
            if (timer) clearTimer(timer);
            timer = setTimer(() => {
              timer = null;
              void run();
            }, backoff(head.tries));
          }
          // 'pause' (signed out): wait for the next nudge, such as signing back in or coming online.
          return;
        }
      }
    } finally {
      running = false;
    }
  }

  return {
    /** Queue a change. Resolves with the server's answer, whenever that comes; rejects only if it gives up. */
    push(change: { path: string; method: string; body?: unknown }): Promise<unknown> {
      const entry: OutboxEntry = { ...change, seq: ++seq, at: now(), tries: 0 };
      queue.push(entry);
      const done = new Promise((resolve, reject) => waiters.set(entry.seq, { resolve, reject }));
      changed();
      void run();
      return done;
    },
    /** Try again now (back online, or the app came to the front). */
    nudge() {
      if (timer) {
        clearTimer(timer);
        timer = null;
      }
      void run();
    },
    /** Drop everything still waiting, without sending it (starting fresh, or signing out). */
    clear() {
      if (timer) {
        clearTimer(timer);
        timer = null;
      }
      queue = [];
      for (const w of waiters.values()) w.resolve(undefined);
      waiters.clear();
      changed();
    },
    size: () => queue.length,
    /** When the oldest unsent change was made, or null when everything's sent. */
    oldest: () => (queue.length ? queue[0].at : null),
    pending: () => queue.map((e) => ({ ...e })),
    /** Resolves once everything queued so far has gone out (or given up). */
    drained(): Promise<void> {
      if (!queue.length) return Promise.resolve();
      return new Promise((r) => drainWaiters.add(r));
    },
  };
}

export type Outbox = ReturnType<typeof createOutbox>;
