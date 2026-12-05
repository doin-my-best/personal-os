import { asc, eq } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import { db } from '../db/client.js';
import { type AreaRow, areas } from '../db/schema.js';
import { getSetting, setSetting } from './settings.js';

/** For now, so the app stays focused. */
export const AREA_CAP = 10;

export const listAreas = (): Promise<AreaRow[]> => db.select().from(areas).orderBy(asc(areas.sort), asc(areas.createdAt));

/** The area, or a 400 if there's no such area. */
export async function requireArea(id: string): Promise<AreaRow> {
  const [a] = await db.select().from(areas).where(eq(areas.id, id));
  if (!a) throw new HTTPException(400, { message: `There's no area called "${id}"` });
  return a;
}

export async function isNumbered(id: string | null | undefined): Promise<boolean> {
  if (!id) return false;
  const [a] = await db.select({ numbered: areas.numbered }).from(areas).where(eq(areas.id, id));
  return !!a?.numbered;
}

/** "Side Projects!" → "side-projects", made unique among existing ids. */
export function slugFor(name: string, taken: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'area';
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** Icons picked under the old Settings → Icons move onto the areas themselves, once. */
export async function adoptOldAreaIcons() {
  const old = await getSetting<Record<string, string> | null>('areaIcons', null);
  if (!old) return;
  for (const [id, icon] of Object.entries(old)) if (/^[a-zA-Z]{1,30}$/.test(icon)) await db.update(areas).set({ icon }).where(eq(areas.id, id));
  await setSetting('areaIcons', null);
}
