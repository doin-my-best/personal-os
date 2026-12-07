import { db } from "../db/client.js";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { areas, habits, listItems, lists } from "../db/schema.js";
import { getSetting, setSetting } from "./settings.js";

/** The five areas every new account starts with (the same ones migration 0003 adds). */
export const DEFAULT_AREAS = [
  {
    id: "work",
    name: "Work",
    icon: "briefcase",
    color: "#3E5FCB",
    sort: 0,
    numbered: true,
  },
  {
    id: "home",
    name: "Home",
    icon: "house",
    color: "#7A4FB5",
    sort: 1,
    numbered: false,
  },
  {
    id: "family",
    name: "Family",
    icon: "smile",
    color: "#D9822B",
    sort: 2,
    numbered: false,
  },
  {
    id: "health",
    name: "Health",
    icon: "pulse",
    color: "#C2417A",
    sort: 3,
    numbered: false,
  },
  {
    id: "personal",
    name: "Personal",
    icon: "user",
    color: "#1F8A70",
    sort: 4,
    numbered: false,
  },
];

/** Starter habits and lists for a brand-new account, once. */
export async function seed() {
  if (await getSetting("seeded", false)) return;
  const [h] = await db.select({ n: sql<number>`count(*)::int` }).from(habits);
  if (h.n === 0)
    await db.insert(habits).values([
      { name: "Water", kind: "count", target: 8, sort: 0 },
      { name: "Meditate", kind: "check", target: 1, sort: 1 },
      { name: "Walk", kind: "check", target: 1, sort: 2 },
    ]);
  const [l] = await db.select({ n: sql<number>`count(*)::int` }).from(lists);
  if (l.n === 0)
    await db.insert(lists).values([
      { name: "Watch", section: "hobbies", sort: 0 },
      { name: "Read", section: "hobbies", sort: 1 },
      { name: "Listen", section: "hobbies", sort: 2 },
      { name: "Play", section: "hobbies", sort: 3 },
      { name: "Groceries", section: "home", sort: 0 },
    ]);
  await setSetting("seeded", true);
  await setSetting("listsMerged", true);
}

/**
 * Once per account: the old starter lists "Play" and "Games" become one "Play" list (with the controller icon).
 * Only when both starters are still there under those names; lists you made or renamed are left alone.
 */
export async function mergePlayLists() {
  if (await getSetting("listsMerged", false)) return;
  const rows = await db
    .select()
    .from(lists)
    .where(
      and(
        eq(lists.section, "hobbies"),
        isNull(lists.personId),
        inArray(lists.name, ["Play", "Games"]),
      ),
    );
  const play = rows.find((l) => l.name === "Play");
  const games = rows.find((l) => l.name === "Games");
  if (play && games && rows.length === 2) {
    await db.transaction(async (tx) => {
      const have = await tx
        .select({ title: listItems.title })
        .from(listItems)
        .where(eq(listItems.listId, play.id));
      const titles = new Set(have.map((i) => i.title.trim().toLowerCase()));
      const moving = await tx
        .select()
        .from(listItems)
        .where(eq(listItems.listId, games.id));
      for (const item of moving) {
        const key = item.title.trim().toLowerCase();
        if (titles.has(key)) continue;
        titles.add(key);
        await tx
          .update(listItems)
          .set({ listId: play.id })
          .where(eq(listItems.id, item.id));
      }
      // What's left in Games is only duplicates, so it goes with the list.
      await tx.delete(lists).where(eq(lists.id, games.id));
    });
    // Play takes the controller: drop an old icon choice so the default (the controller) shows.
    const icons = await getSetting<Record<string, string>>("listIcons", {});
    if (icons[play.id] && icons[play.id] !== "gamepad") {
      const { [play.id]: _, ...rest } = icons;
      await setSetting("listIcons", rest);
    }
  }
  await setSetting("listsMerged", true);
}

/** Restore the starter areas (after a reset wiped them). */
export async function seedAreas() {
  const [a] = await db.select({ n: sql<number>`count(*)::int` }).from(areas);
  if (a.n === 0) await db.insert(areas).values(DEFAULT_AREAS);
}
