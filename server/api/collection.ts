import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../db/client.js';
import { FLAGS, evaluate, markSeen, setFlag, viewOf } from '../lib/collection.js';

export const collectionApi = new Hono();

/** Everything in the Collection, after checking for anything newly earned. */
collectionApi.get('/collection', async (c) => {
  const { state, stats } = await evaluate(db);
  return c.json(viewOf(state, stats));
});

/** These unlocks have had their moment, so they won't be celebrated again. */
collectionApi.post('/collection/seen', async (c) => {
  const { ids } = z.object({ ids: z.array(z.string().max(60)).max(200) }).parse(await c.req.json());
  await markSeen(ids);
  return c.json({ ok: true });
});

/** A one-time first the data can't show later, like emptying Catch up. */
collectionApi.post('/collection/flag', async (c) => {
  const { name } = z.object({ name: z.enum(FLAGS) }).parse(await c.req.json());
  await setFlag(name);
  return c.json({ ok: true });
});
