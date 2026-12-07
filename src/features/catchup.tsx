/**
 * Catch up: actions whose day has passed leave Today and wait here as a deck of cards, with no
 * "overdue" anywhere. Swipe right for today, left to let it go, or up for later: the farther up,
 * the later it goes.
 */
import { useQueryClient } from "@tanstack/react-query";
import {
  type CSSProperties,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import {
  type TaskItem,
  addDays,
  api,
  nextWeekday,
  parseDate,
  scheduleRefresh,
  today,
  useApi,
} from "../api";
import { AreaTag } from "../components/AreaTag";
import { Icon } from "../components/Icon";
import { PageHeader } from "../components/PageHeader";
import { useUI } from "../ui";
import { markFirst } from "./collection/useUnlocked";
import "./catchup.css";

/* ---------- where a card can go ---------- */

type Tier = { label: string; date: string };
type Dest = { to: "today" } | { to: "never" } | { to: "later"; tier: number };

function tiersFrom(t: string): Tier[] {
  const d = parseDate(t);
  const firstOfNext = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const iso = `${firstOfNext.getFullYear()}-${String(firstOfNext.getMonth() + 1).padStart(2, "0")}-01`;
  const weekendLabel =
    d.getDay() === 6 || d.getDay() === 0 ? "Next weekend" : "This weekend";
  const dated: Tier[] = [
    { label: "Tomorrow", date: addDays(t, 1) },
    { label: weekendLabel, date: nextWeekday(t, 6) },
    { label: "Next week", date: nextWeekday(t, 1) },
    { label: "Next month", date: iso },
  ];
  // Nearest first, and no two stops on the same day (on a Friday, tomorrow is the weekend).
  const seen = new Set<string>();
  const ordered = dated
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter((x) => !seen.has(x.date) && seen.add(x.date));
  return [...ordered, { label: "Someday", date: "someday" }];
}

const shortDate = (s: string) =>
  s === "someday"
    ? "No date"
    : parseDate(s).toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      });

/** "planned for yesterday", "planned for last Tuesday", "planned a few weeks ago". */
export function plannedFor(due: string | null, t: string) {
  if (!due) return "";
  const days = Math.round((+parseDate(t) - +parseDate(due)) / 86_400_000);
  if (days <= 1) return "Planned for yesterday";
  if (days < 7)
    return `Planned for last ${parseDate(due).toLocaleDateString(undefined, { weekday: "long" })}`;
  if (days < 14) return "Planned about a week ago";
  if (days < 28) return "Planned a few weeks ago";
  return `Planned for ${parseDate(due).toLocaleDateString(undefined, { month: "long", day: "numeric", ...(parseDate(due).getFullYear() !== parseDate(t).getFullYear() ? { year: "numeric" } : {}) })}`;
}

/** The first couple of lines of an action's notes, without outline markers. */
function preview(body: string) {
  return body
    .split("\n")
    .map((l) =>
      l
        .replace(/^[\t ]*(?:[-*+]|\d+\.)?\s*(?:\[[ xX]\]\s*)?/, "")
        .replace(/\[\[(?:\w+:)?[^|\]]*\|?([^\]]*)\]\]/g, "$1")
        .replace(/[*_`#>]/g, "")
        .trim(),
    )
    .filter(Boolean)
    .slice(0, 2)
    .join(" · ");
}

const buzz = () => {
  try {
    navigator.vibrate?.(8);
  } catch {}
};

const reducedMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/* ---------- Today's line ---------- */

/** A soft line in the Today header saying how many things are waiting to be caught up on. */
export function CatchUpLine() {
  const t = today();
  const { data } = useApi<{ catchup?: number }>("/api/counts", ["counts", t]);
  const n = data?.catchup ?? 0;
  if (!n) return null;
  return (
    <Link to="/catch-up" className="catchup-line">
      {n === 1 ? "1 thing" : `${n} things`} to catch up on
      <Icon name="chevron" size={13} />
    </Link>
  );
}

/* ---------- the deck ---------- */

type Was = { id: string; status: TaskItem["status"]; dueDate: string | null };

export function CatchUpPage() {
  // A new visit to the page gets the peek demo again.
  useEffect(() => () => void (peeked = false), []);
  const t = today();
  const ui = useUI();
  const qc = useQueryClient();
  const { data } = useApi<TaskItem[]>("/api/catchup", ["catchup", t]);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [choosing, setChoosing] = useState(false);
  const tiers = useMemo(() => tiersFrom(t), [t]);
  const deck = (data ?? []).filter((i) => !gone.has(i.id));
  const top = deck[0];

  const hide = (ids: string[], on: boolean) =>
    setGone((g) => {
      const n = new Set(g);
      for (const id of ids) on ? n.add(id) : n.delete(id);
      return n;
    });

  const undo = useCallback(
    async (moved: Was[] | { id: string; dueDate: string | null }[]) => {
      await api("/api/catchup/restore", { method: "POST", body: { moved } });
      hide(
        moved.map((m) => m.id),
        false,
      );
      scheduleRefresh(0);
    },
    [],
  );

  const send = useCallback(
    async (item: TaskItem, dest: Dest) => {
      setChoosing(false);
      hide([item.id], true);
      buzz();
      const tier = dest.to === "later" ? tiers[dest.tier] : null;
      const body =
        dest.to === "later"
          ? { to: "later", date: tier!.date }
          : { to: dest.to };
      try {
        const res = await api<{ was: Was }>(`/api/catchup/${item.id}`, {
          method: "POST",
          body,
        });
        const text =
          dest.to === "today"
            ? "Moved to today"
            : dest.to === "never"
              ? "Let it go"
              : tier!.date === "someday"
                ? "Moved to someday"
                : `Moved to ${tier!.label.toLowerCase()}`;
        ui.toast(text, { label: "Undo", run: () => void undo([res.was]) });
      } catch {
        hide([item.id], false);
        ui.toast("That didn’t save. Try again.");
      } finally {
        scheduleRefresh();
      }
    },
    [tiers, ui, qc, undo],
  );

  const allToToday = async () => {
    const ids = deck.map((i) => i.id);
    hide(ids, true);
    const res = await api<{ moved: { id: string; dueDate: string | null }[] }>(
      "/api/catchup/all",
      { method: "POST" },
    );
    ui.toast(`Moved ${ids.length} to today`, {
      label: "Undo",
      run: () => void undo(res.moved),
    });
    scheduleRefresh();
  };

  // Emptying the deck yourself is a first worth remembering (it earns a badge in your Collection).
  const emptied = !!data && !deck.length && gone.size > 0;
  useEffect(() => {
    if (emptied) void markFirst("catchupCleared").then(() => scheduleRefresh());
  }, [emptied]);

  // Desktop keys: → today, ← let go, ↑ then 1 to 5 for later.
  useEffect(() => {
    if (!top) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (
        /input|textarea|select/i.test(el.tagName) ||
        el.isContentEditable ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      if (e.key === "ArrowRight") send(top, { to: "today" });
      else if (e.key === "ArrowLeft") send(top, { to: "never" });
      else if (e.key === "ArrowUp") setChoosing(true);
      else if (e.key === "Escape") setChoosing(false);
      else if (
        choosing &&
        /^[1-9]$/.test(e.key) &&
        Number(e.key) <= tiers.length
      )
        send(top, { to: "later", tier: Number(e.key) - 1 });
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [top, choosing, send, tiers.length]);

  return (
    <div className="page narrow catchup">
      <PageHeader
        back={{ to: "/", label: "Today" }}
        title="Catch up"
        aside={
          deck.length > 0 && <span className="eyebrow">{deck.length} left</span>
        }
      />

      {data && !deck.length && (
        <div className="catchup-done">
          <span className="catchup-done-mark">
            <Icon name="check" size={22} stroke={2} />
          </span>
          <h2>All caught up</h2>
          <p className="muted">
            Nothing from earlier is waiting on you. Nice work.
          </p>
          <Link to="/" className="btn">
            Back to Today
          </Link>
        </div>
      )}

      {top && (
        <>
          <p className="catchup-hint muted small">
            These slipped past their day. It happens. Swipe each card to give it
            a new home.
          </p>
          <div className="swipe-guide" aria-hidden>
            <span className="sg never">
              <Icon name="arrowLeft" size={14} stroke={2} /> Nevermind
            </span>
            <span className="sg to-later">
              <Icon name="arrowUp" size={14} stroke={2} /> Later
            </span>
            <span className="sg today">
              Today <Icon name="arrowRight" size={14} stroke={2} />
            </span>
          </div>
          <div className="deck" aria-live="polite">
            {deck
              .slice(0, 3)
              .reverse()
              .map((item, i, shown) => {
                const depth = shown.length - 1 - i;
                return depth === 0 ? (
                  <Card
                    key={item.id}
                    item={item}
                    t={t}
                    tiers={tiers}
                    onSend={send}
                    onOpen={() => ui.openItem(item)}
                  />
                ) : (
                  <div
                    key={item.id}
                    className={`deck-card behind d${depth}`}
                    style={{ "--depth": depth } as CSSProperties}
                    aria-hidden
                  >
                    <CardFace item={item} t={t} />
                  </div>
                );
              })}
          </div>

          {choosing ? (
            <div className="catchup-tiers" role="group" aria-label="Later">
              {tiers.map((tier, i) => (
                <button
                  key={tier.label}
                  className="btn sm"
                  onClick={() => send(top, { to: "later", tier: i })}
                >
                  {tier.label}
                  <span className="faint">{shortDate(tier.date)}</span>
                </button>
              ))}
              <button
                className="btn sm ghost"
                onClick={() => setChoosing(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="catchup-tap">
              <span className="catchup-or small faint">or tap</span>
              <div className="catchup-actions" role="group" aria-label="Or tap">
                <button
                  className="catchup-btn never"
                  onClick={() => send(top, { to: "never" })}
                >
                  <Icon name="x" size={16} stroke={2} />
                  Nevermind
                </button>
                <button
                  className="catchup-btn to-later"
                  onClick={() => setChoosing(true)}
                >
                  <Icon name="arrowUp" size={16} stroke={2} />
                  Later
                </button>
                <button
                  className="catchup-btn today"
                  onClick={() => send(top, { to: "today" })}
                >
                  <Icon name="today" size={16} stroke={2} />
                  Today
                </button>
              </div>
            </div>
          )}

          <p className="catchup-keys small faint">
            ← nevermind · ↑ later, then a number · → today
          </p>
          {deck.length > 1 && (
            <button className="btn ghost sm catchup-all" onClick={allToToday}>
              Bring all {deck.length} to today
            </button>
          )}
        </>
      )}
    </div>
  );
}

function CardFace({ item, t }: { item: TaskItem; t: string }) {
  const notes = preview(item.body ?? "");
  return (
    <>
      <div className="deck-meta small muted">
        {item.area && <AreaTag id={item.area} static />}
        <span>{plannedFor(item.dueDate, t)}</span>
      </div>
      <h2 className="deck-title">{item.title}</h2>
      {item.parentId && item.parentTitle && (
        <p className="small muted deck-line">
          <Icon name="corner" size={12} stroke={2} /> A step of{" "}
          {item.parentTitle}
        </p>
      )}
      {item.subTotal > 0 && (
        <p className="small muted deck-line">
          {item.subTotal - item.subOpen} of {item.subTotal} steps done
        </p>
      )}
      {notes && <p className="deck-notes small">{notes}</p>}
    </>
  );
}

/* ---------- the top card, which you can throw ---------- */

const SIDE = 110; // px sideways to commit to today or nevermind
const UP = 56; // px up before "later" starts
const STEP = 64; // px per later tier

function intent(dx: number, dy: number, tierCount: number): Dest | null {
  const up = -dy;
  if (up > UP && up > Math.abs(dx))
    return {
      to: "later",
      tier: Math.min(tierCount - 1, Math.floor((up - UP) / STEP)),
    };
  if (dx > SIDE) return { to: "today" };
  if (dx < -SIDE) return { to: "never" };
  return null;
}

/** The peek demo plays once per visit to the page. */
let peeked = false;

function Card({
  item,
  t,
  tiers,
  onSend,
  onOpen,
}: {
  item: TaskItem;
  t: string;
  tiers: Tier[];
  onSend: (i: TaskItem, d: Dest) => void;
  onOpen: () => void;
}) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const [drag, setDrag] = useState({ x: 0, y: 0, active: false });
  const [fly, setFly] = useState<{ x: number; y: number } | null>(null);
  const lastTier = useRef<number | null>(null);
  const moved = useRef(false);
  const peeking = useRef<number[]>([]);

  // Show, don't tell: the first card of a visit leans right, left, and up on its own so it's clear the cards
  // move. Any touch stops it.
  useEffect(() => {
    if (peeked || reducedMotion()) return;
    peeked = true;
    const steps: [number, number, number][] = [
      [700, 64, 0],
      [1300, 0, 0],
      [1650, -64, 0],
      [2250, 0, 0],
      [2600, 0, -46],
      [3200, 0, 0],
    ];
    peeking.current = steps.map(([at, x, y]) =>
      window.setTimeout(() => setDrag({ x, y, active: false }), at),
    );
    return stopPeek;
  }, []);
  const stopPeek = () => {
    peeking.current.forEach((id) => window.clearTimeout(id));
    peeking.current = [];
  };

  const dest = intent(drag.x, drag.y, tiers.length);
  // Hints show before the commit point, so you can see where it would go.
  const lean =
    dest ??
    (drag.x > 30
      ? { to: "today" as const }
      : drag.x < -30
        ? { to: "never" as const }
        : -drag.y > 24
          ? { to: "later" as const, tier: 0 }
          : null);
  const strength = dest ? 1 : lean ? 0.45 : 0;

  const down = (e: PointerEvent) => {
    if (e.button !== 0 || fly) return;
    stopPeek();
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    moved.current = false;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ x: 0, y: 0, active: true });
  };
  const move = (e: PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const x = e.clientX - s.x;
    const y = Math.min(e.clientY - s.y, 40);
    if (Math.hypot(x, y) > 6) moved.current = true;
    setDrag({ x, y, active: true });
    const d = intent(x, y, tiers.length);
    const tier = d?.to === "later" ? d.tier : d ? -1 : null;
    if (tier !== lastTier.current) {
      if (tier !== null) buzz();
      lastTier.current = tier;
    }
  };
  const up = (e: PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    start.current = null;
    lastTier.current = null;
    const d = intent(drag.x, drag.y, tiers.length);
    if (!moved.current) {
      setDrag({ x: 0, y: 0, active: false });
      onOpen();
      return;
    }
    if (!d) {
      setDrag({ x: 0, y: 0, active: false });
      return;
    }
    const w = window.innerWidth;
    const target =
      d.to === "today"
        ? { x: w, y: drag.y }
        : d.to === "never"
          ? { x: -w, y: drag.y }
          : { x: drag.x, y: -window.innerHeight };
    if (reducedMotion()) return onSend(item, d);
    setFly(target);
    window.setTimeout(() => onSend(item, d), 200);
  };
  const cancel = () => {
    start.current = null;
    lastTier.current = null;
    setDrag({ x: 0, y: 0, active: false });
  };

  const x = fly?.x ?? drag.x;
  const y = fly?.y ?? drag.y;
  const style = {
    transform: `translate(${x}px, ${y}px) rotate(${x / 18}deg)`,
    transition: drag.active && !fly ? "none" : undefined,
    "--lean": strength,
  } as CSSProperties;

  const label = lean
    ? lean.to === "today"
      ? "Today"
      : lean.to === "never"
        ? "Nevermind"
        : dest?.to === "later"
          ? tiers[dest.tier].label
          : "Later"
    : null;
  const sub =
    dest?.to === "later"
      ? shortDate(tiers[dest.tier].date)
      : lean?.to === "never"
        ? "This task will be deleted"
        : null;
  const stampIcon = lean
    ? lean.to === "never"
      ? "x"
      : lean.to === "today"
        ? "today"
        : "arrowUp"
    : null;

  return (
    <div
      className={`deck-card top${lean ? ` lean-${lean.to}` : ""}${fly ? " flying" : ""}`}
      style={style}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
      role="button"
      tabIndex={0}
      aria-label={`${item.title}. ${plannedFor(item.dueDate, t)}. Swipe right for today, up for later, or left for nevermind, which deletes it.`}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
    >
      <CardFace item={item} t={t} />
      {label && (
        <div className="deck-dest" aria-hidden>
          <span className="deck-dest-label">
            {stampIcon && <Icon name={stampIcon} size={14} stroke={2.4} />}
            {label}
          </span>
          {sub && <span className="deck-dest-sub">{sub}</span>}
          {lean?.to === "later" && (
            <span className="deck-ladder">
              {tiers.map((tier, i) => (
                <span
                  key={tier.label}
                  className={
                    dest?.to === "later" && dest.tier === i ? "on" : ""
                  }
                />
              ))}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
