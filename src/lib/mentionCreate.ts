/**
 * Creating things from "@" in a note. When what you typed after @ isn't already something, the menu ends with
 * ways to make it: a person, a task, an event, or a note, named with your words.
 */

export type CreateKind = "person" | "task" | "event" | "note";
export type CreateOption = { kind: CreateKind; label: string; text: string };

const ORDER: CreateKind[] = ["person", "task", "event", "note"];
const NOUN: Record<CreateKind, string> = {
  person: "person",
  task: "task",
  event: "event",
  note: "note",
};

/** "@person Pat" or "@meeting lunch" narrows the menu to one kind, the same as the search does. */
const TYPE_WORDS: Record<string, CreateKind> = {
  person: "person",
  people: "person",
  task: "task",
  tasks: "task",
  action: "task",
  actions: "task",
  event: "event",
  events: "event",
  meeting: "event",
  note: "note",
  notes: "note",
};

/** "Pat Lee" is Pat and Lee; "Mary Ann Smith" is Mary Ann and Smith; one word is just a first name. */
export function splitName(text: string): {
  firstName: string;
  lastName: string | null;
} {
  const t = text.trim().replace(/\s+/g, " ");
  const i = t.lastIndexOf(" ");
  return i < 0
    ? { firstName: t, lastName: null }
    : { firstName: t.slice(0, i), lastName: t.slice(i + 1) };
}

/**
 * The create options for what was typed after @, given what the search already found. A kind is skipped when
 * something of that kind already has exactly this name.
 */
export function createOptions(
  query: string,
  hits: { type: string; label: string }[],
): CreateOption[] {
  let q = query.trim().replace(/\s+/g, " ");
  let only: CreateKind | null = null;
  const [first, ...rest] = q.split(" ");
  if (first && TYPE_WORDS[first.toLowerCase()] && rest.length) {
    only = TYPE_WORDS[first.toLowerCase()];
    q = rest.join(" ");
  }
  if (!q || q.length > 80) return [];
  const same = (kind: CreateKind) =>
    hits.some(
      (h) =>
        h.type === kind && h.label.trim().toLowerCase() === q.toLowerCase(),
    );
  return ORDER.filter((k) => (!only || only === k) && !same(k)).map((kind) => ({
    kind,
    label: `New ${NOUN[kind]}: ${q}`,
    text: q,
  }));
}
