import { useEffect, useRef, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  type Area,
  type TaskRef,
  addDays,
  api,
  friendlyDate,
  formatTimeFull,
  parseDate,
  taskLabel,
  today,
  useAct,
  useApi,
  useRemove,
  newId,
} from "../api";
import {
  type DayMarks,
  MonthCalendar,
  monthOf,
} from "../components/MonthCalendar";
import { Icon } from "../components/Icon";
import { AreaTag } from "../components/AreaTag";
import { AreaChips, useAreaParam } from "../components/AreaFilter";
import { useAreas } from "../areas";
import { PageHeader } from "../components/PageHeader";
import { NoteEditor } from "../components/OutlineEditor";
import { resolveTarget } from "../components/Markdown";
import { useUI } from "../ui";

export type NoteRow = {
  id: string;
  kind: string;
  title: string;
  date: string | null;
  startTime: string | null;
  area: Area | null;
  updatedAt: string;
  snippet: string;
};
type NotePage = { items: NoteRow[]; hasMore: boolean };

const PAGE = 40;

export function NotesPage() {
  const [params, setParams] = useSearchParams();
  // Meetings became Events; old links with ?kind=meeting land on the Events tab.
  const raw = params.get("kind") ?? "note";
  const kind = raw === "meeting" ? "events" : raw;
  const ui = useUI();
  return (
    <div className="page narrow">
      <PageHeader
        title="Notes"
        actions={
          <button
            type="button"
            className="ph-add"
            onClick={() => ui.openCapture("note")}
            aria-label="New note"
            title="New note"
          >
            <Icon name="plus" size={18} stroke={2} />
          </button>
        }
      />
      <div className="seg" role="tablist" style={{ alignSelf: "flex-start" }}>
        {[
          ["note", "Notes"],
          ["events", "Events"],
          ["daily", "Daily"],
        ].map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={kind === k}
            className={kind === k ? "on" : ""}
            onClick={() => setParams(k === "note" ? {} : { kind: k })}
          >
            {l}
          </button>
        ))}
      </div>
      {kind === "note" ? (
        <NoteList />
      ) : kind === "events" ? (
        <EventNotes />
      ) : (
        <DatedList kind="daily" />
      )}
    </div>
  );
}

function monthLabel(d: string) {
  const [y, m] = d.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
}

export function NoteRowLink({
  n,
  showArea = true,
}: {
  n: NoteRow;
  showArea?: boolean;
}) {
  return (
    <Link
      to={n.kind === "daily" ? `/daily/${n.date}` : `/notes/${n.id}`}
      className="row note-row"
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 500 }}>
          {n.kind === "daily"
            ? parseDate(n.date!).toLocaleDateString(undefined, {
                weekday: "long",
                month: "long",
                day: "numeric",
              })
            : n.title || "Untitled"}
        </div>
        {n.snippet && <div className="small muted one-line">{n.snippet}</div>}
      </div>
      <span
        className="small muted"
        style={{ whiteSpace: "nowrap", textAlign: "right" }}
      >
        {n.kind === "meeting" && n.date
          ? `${friendlyDate(n.date)}${n.startTime ? ` · ${formatTimeFull(n.startTime)}` : ""}`
          : ""}
        {showArea && n.kind === "note" && n.area ? (
          <AreaTag id={n.area} on="notes" />
        ) : (
          ""
        )}
      </span>
    </Link>
  );
}

/** Notes: search, area filter, recent or A to Z, grouped by month, 40 at a time. */
function NoteList() {
  const [q, setQ] = useState("");
  const [area, setArea] = useAreaParam();
  const [sort, setSort] = useState<"recent" | "title">("recent");
  const [count, setCount] = useState(PAGE);
  useEffect(() => setCount(PAGE), [q, area, sort]);
  const qs = new URLSearchParams({ kind: "note", sort, limit: String(count) });
  if (q.trim()) qs.set("q", q.trim());
  if (area) qs.set("area", area);
  const { data, isFetching } = useApi<NotePage>(`/api/notes?${qs}`);
  const groups = new Map<string, NoteRow[]>();
  for (const n of data?.items ?? []) {
    const key = sort === "title" ? "" : monthLabel(n.updatedAt.slice(0, 10));
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }
  return (
    <>
      <AreaChips value={area} onChange={setArea} />
      <div className="field-row">
        <input
          className="input"
          style={{ flex: "1 1 200px" }}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search notes"
          aria-label="Search notes"
        />
        <div className="seg" role="group" aria-label="Sort">
          <button
            className={sort === "recent" ? "on" : ""}
            onClick={() => setSort("recent")}
          >
            Recent
          </button>
          <button
            className={sort === "title" ? "on" : ""}
            onClick={() => setSort("title")}
          >
            A to Z
          </button>
        </div>
      </div>
      {data && !data.items.length && (
        <p className="empty">
          {q || area
            ? "No notes match that."
            : "No notes yet. Your first one is a tap away."}
        </p>
      )}
      {[...groups.entries()].map(([label, list]) => (
        <section key={label || "all"} className="section">
          {label && <h2 className="h2">{label}</h2>}
          <ul className="rows">
            {list.map((n) => (
              <li key={n.id}>
                <NoteRowLink n={n} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {data?.hasMore && (
        <button
          className="btn"
          style={{ alignSelf: "center" }}
          disabled={isFetching}
          onClick={() => setCount((c) => c + PAGE)}
        >
          Show more
        </button>
      )}
    </>
  );
}

type EventWithNotes = {
  id: string;
  title: string;
  date: string;
  startTime: string | null;
  area: Area | null;
  recurrence: string | null;
};

/** Notes from your events, newest first and grouped by month, then any older meeting notes so nothing gets lost. */
function EventNotes() {
  const { data: evs } = useApi<EventWithNotes[]>("/api/events/with-notes");
  const { data: old } = useApi<NotePage>("/api/notes?kind=meeting&limit=200");
  type Entry = { key: string; date: string; el: React.ReactNode };
  const entries: Entry[] = [
    ...(evs ?? []).map((e) => ({
      key: `e:${e.id}`,
      date: e.date,
      el: (
        <Link to={`/e/${e.id}`} className="row note-row">
          <Icon name="calendar" size={16} className="faint" />
          <div
            style={{ flex: 1, minWidth: 0, fontWeight: 500 }}
            className="one-line"
          >
            {e.title}
          </div>
          <span
            className="small muted"
            style={{
              whiteSpace: "nowrap",
              textAlign: "right",
              display: "inline-flex",
              gap: 8,
              alignItems: "center",
            }}
          >
            {e.area && <AreaTag id={e.area} static />}
            {friendlyDate(e.date)}
            {e.startTime ? ` · ${formatTimeFull(e.startTime)}` : ""}
          </span>
        </Link>
      ),
    })),
    ...(old?.items ?? []).map((n) => ({
      key: `n:${n.id}`,
      date: n.date ?? n.updatedAt.slice(0, 10),
      el: <NoteRowLink n={n} />,
    })),
  ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const months = new Map<string, Entry[]>();
  for (const e of entries)
    months.set(e.date.slice(0, 7), [
      ...(months.get(e.date.slice(0, 7)) ?? []),
      e,
    ]);
  if (!evs || !old) return null;
  if (!entries.length)
    return <p className="empty">Notes from your events will show up here.</p>;
  return (
    <>
      {[...months.entries()].map(([m, list]) => (
        <section key={m} className="section">
          <h2 className="h2">
            {monthLabel(`${m}-01`)} <span className="count">{list.length}</span>
          </h2>
          <ul className="rows">
            {list.map((e) => (
              <li key={e.key}>{e.el}</li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** Daily notes: a month calendar (dots mark days with notes) over that month's list. */
function DatedList({ kind }: { kind: "meeting" | "daily" }) {
  const nav = useNavigate();
  const [ym, setYm] = useState(monthOf(today()));
  const [day, setDay] = useState<string | null>(null);
  const { data: marks } = useApi<DayMarks>(`/api/notes/calendar?month=${ym}`);
  const qs = new URLSearchParams({ kind, limit: "200" });
  if (day) qs.set("day", day);
  else qs.set("month", ym);
  const { data } = useApi<NotePage>(`/api/notes?${qs}`);
  useEffect(() => setDay(null), [ym]);
  const dayLabel = day
    ? parseDate(day).toLocaleDateString(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
      })
    : "";

  return (
    <>
      <MonthCalendar
        ym={ym}
        setYm={setYm}
        selected={day}
        onSelect={setDay}
        marks={marks ?? {}}
      />
      <section className="section">
        <h2 className="h2">
          {day ? dayLabel : monthLabel(`${ym}-01`)}
          <span className="count">{data?.items.length || ""}</span>
          <span className="grow" />
          {kind === "meeting" && (
            <button
              className="btn ghost sm"
              onClick={() =>
                nav(`/notes/new?kind=meeting&date=${day ?? today()}`)
              }
            >
              <Icon name="plus" size={14} /> Meeting
            </button>
          )}
          {kind === "daily" && (
            <button
              className="btn ghost sm"
              onClick={() => nav(`/daily/${day ?? today()}`)}
            >
              <Icon name="edit" size={14} />{" "}
              {day && !marks?.[day]?.daily ? "Write" : "Open"}{" "}
              {day ? "this day" : "today"}
            </button>
          )}
        </h2>
        {data && !data.items.length && (
          <p className="empty">
            {day
              ? `No ${kind === "meeting" ? "meetings" : "daily note"} this day.`
              : `No ${kind === "meeting" ? "meetings" : "daily notes"} this month.`}
          </p>
        )}
        <ul className="rows">
          {(data?.items ?? []).map((n) => (
            <li key={n.id}>
              <NoteRowLink n={n} />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

/** /notes/new?kind=meeting&taskId=…&date=… creates the note, then opens it. */
export function NewNotePage() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const act = useAct();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const kind = params.get("kind") === "meeting" ? "meeting" : "note";
    const now = new Date();
    const start = `${String(Math.min(22, now.getHours() + 1)).padStart(2, "0")}:00`;
    const end = `${String(Math.min(23, now.getHours() + 2)).padStart(2, "0")}:00`;
    // The note opens at once; it loads as soon as the save lands.
    const id = newId();
    act({
      path: "/api/notes",
      body: {
        id,
        kind,
        title: "",
        taskId: params.get("taskId") || null,
        ...(kind === "note" && params.get("area")
          ? { area: params.get("area") }
          : {}),
        ...(kind === "meeting"
          ? {
              date: params.get("date") || today(),
              startTime: start,
              endTime: end,
            }
          : {}),
        personIds: params.get("personId")
          ? [params.get("personId")]
          : undefined,
      },
    }).catch(() => nav("/notes", { replace: true }));
    nav(`/notes/${id}?fresh=1`, { replace: true });
  }, [act, nav, params]);
  return null;
}

type NoteDetail = {
  note: {
    id: string;
    kind: string;
    title: string;
    body: string;
    date: string | null;
    startTime: string | null;
    endTime: string | null;
    taskId: string | null;
    area: Area | null;
  };
  people: { id: string; name: string }[];
  task: { id: string; number: string | null; title: string } | null;
  backlinks: { id: string; kind: string; title: string; date: string | null }[];
};

export function NotePage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { data } = useApi<NoteDetail>(`/api/notes/${id}`);
  const picker = useApi<TaskRef[]>("/api/tasks", ["task-picker"]);
  const areas = useAreas();
  const act = useAct();
  const remove = useRemove();
  const nav = useNavigate();
  const ui = useUI();
  const [title, setTitle] = useState("");
  useEffect(() => setTitle(data?.note.title ?? ""), [data?.note.title]);
  if (!data) return null;
  const n = data.note;
  const save = (body: Record<string, unknown>) =>
    act({ path: `/api/notes/${n.id}`, method: "PATCH", body });
  const meeting = n.kind === "meeting";

  return (
    <div className="page narrow">
      <div className="head-group">
        <PageHeader
          back={{
            to: meeting ? "/notes?kind=events" : `/notes?kind=${n.kind}`,
            label: meeting ? "Events" : "Notes",
          }}
          title={
            <input
              className="title-input"
              value={title}
              autoFocus={params.get("fresh") === "1"}
              placeholder={meeting ? "Meeting name" : "Untitled"}
              aria-label="Title"
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => title !== n.title && save({ title: title.trim() })}
              onKeyDown={(e) =>
                e.key === "Enter" && (e.target as HTMLInputElement).blur()
              }
            />
          }
        />
        {meeting && (
          <div className="field-row">
            <input
              className="input"
              type="date"
              style={{ width: "auto" }}
              value={n.date ?? ""}
              onChange={(e) => save({ date: e.target.value || null })}
              aria-label="Date"
            />
            <input
              className="input"
              type="time"
              style={{ width: "auto" }}
              value={n.startTime ?? ""}
              onChange={(e) => save({ startTime: e.target.value || null })}
              aria-label="Start"
            />
            <span className="muted">to</span>
            <input
              className="input"
              type="time"
              style={{ width: "auto" }}
              value={n.endTime ?? ""}
              onChange={(e) => save({ endTime: e.target.value || null })}
              aria-label="End"
            />
          </div>
        )}
        <div className="field-row">
          <select
            className="select"
            style={{ width: "auto", maxWidth: "100%" }}
            value={n.taskId ?? ""}
            onChange={(e) => save({ taskId: e.target.value || null })}
            aria-label="Linked task"
          >
            <option value="">No linked task</option>
            {data.task &&
              !(picker.data ?? []).some((p) => p.id === data.task!.id) && (
                <option value={data.task.id}>{taskLabel(data.task)}</option>
              )}
            {(picker.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {taskLabel(p)}
              </option>
            ))}
          </select>
          <select
            className="select"
            style={{ width: "auto" }}
            value={n.area ?? ""}
            onChange={(e) => save({ area: e.target.value || null })}
            aria-label="Area"
          >
            <option value="">No area</option>
            {areas.areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          {data.task && (
            <Link to={`/t/${data.task.id}`} className="btn ghost sm">
              Open task <Icon name="chevron" size={14} />
            </Link>
          )}
        </div>
        {meeting && (
          <PeoplePicker
            selected={data.people}
            onChange={(ids) => save({ personIds: ids })}
          />
        )}
      </div>

      <NoteEditor
        key={n.id}
        value={n.body}
        onSave={(body) => save({ body })}
        foldKey={`note:${n.id}`}
        placeholder={
          meeting ? "Notes, decisions, follow-ups" : "Write something"
        }
        startEditing={params.get("fresh") === "1" && !!n.title}
        minHeight={260}
        area={n.area ?? null}
      />

      {data.backlinks.length > 0 && (
        <section className="section">
          <h2 className="h2">Linked from</h2>
          <ul className="rows">
            {data.backlinks.map((b) => (
              <li key={b.id}>
                <Link
                  to={
                    b.kind === "daily" ? `/daily/${b.date}` : `/notes/${b.id}`
                  }
                  className="row"
                >
                  <Icon
                    name={b.kind === "meeting" ? "calendar" : "notes"}
                    size={16}
                  />
                  <span style={{ flex: 1 }}>{b.title || b.date}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div>
        <button
          className="btn ghost danger sm"
          onClick={async () => {
            nav(`/notes?kind=${n.kind}`);
            remove(`/api/notes/${n.id}`, n.id, "Note deleted").catch(() =>
              ui.toast("Couldn't delete that note. Try again."),
            );
          }}
        >
          <Icon name="trash" size={14} /> Delete
        </button>
      </div>
    </div>
  );
}

export function PeoplePicker({
  selected,
  onChange,
}: {
  selected: { id: string; name: string }[];
  onChange: (ids: string[]) => void;
}) {
  const { data: all } =
    useApi<{ id: string; name: string; kind: string }[]>("/api/people");
  const act = useAct();
  const [q, setQ] = useState("");
  const ids = selected.map((s) => s.id);
  const matches = q.trim()
    ? (all ?? [])
        .filter(
          (p) =>
            !ids.includes(p.id) &&
            p.name.toLowerCase().includes(q.trim().toLowerCase()),
        )
        .slice(0, 5)
    : [];
  const exact = (all ?? []).some(
    (p) => p.name.toLowerCase() === q.trim().toLowerCase(),
  );
  return (
    <div className="field-row" style={{ alignItems: "flex-start" }}>
      {selected.map((p) => (
        <span
          key={p.id}
          className="chip accent"
          style={{ fontSize: 13, padding: "4px 8px" }}
        >
          <Link to={`/people/${p.id}`}>{p.name}</Link>
          <button
            aria-label={`Remove ${p.name}`}
            onClick={() => onChange(ids.filter((x) => x !== p.id))}
            style={{ display: "inline-grid" }}
          >
            <Icon name="x" size={12} />
          </button>
        </span>
      ))}
      <div style={{ position: "relative" }}>
        <input
          className="input"
          style={{ width: 200, minHeight: 32, padding: "5px 10px" }}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Add person"
          aria-label="Add person"
          onKeyDown={async (e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (matches[0]) onChange([...ids, matches[0].id]);
            else if (q.trim() && !exact) {
              const id = newId();
              void act({
                path: "/api/people",
                body: { id, name: q.trim(), kind: "work" },
              }).catch(() => {});
              onChange([...ids, id]);
            }
            setQ("");
          }}
        />
        {q.trim() && (
          <div className="menu" style={{ top: "100%", left: 0, marginTop: 4 }}>
            {matches.map((m) => (
              <button
                key={m.id}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange([...ids, m.id]);
                  setQ("");
                }}
              >
                {m.name}
              </button>
            ))}
            {!exact && (
              <button
                onMouseDown={async (e) => {
                  e.preventDefault();
                  const id = newId();
                  void act({
                    path: "/api/people",
                    body: { id, name: q.trim(), kind: "work" },
                  }).catch(() => {});
                  onChange([...ids, id]);
                  setQ("");
                }}
              >
                <Icon name="plus" size={14} /> Add “{q.trim()}”
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function DailyPage() {
  const { date } = useParams();
  const { data } = useApi<{ body: string }>(`/api/daily/${date}`);
  const act = useAct();
  if (!data || !date) return null;
  return (
    <div className="page narrow">
      <PageHeader
        back={{ to: "/notes?kind=daily", label: "Daily" }}
        eyebrow={parseDate(date).toLocaleDateString(undefined, {
          weekday: "long",
        })}
        title={parseDate(date).toLocaleDateString(undefined, {
          month: "long",
          day: "numeric",
        })}
        actions={
          <>
            {date !== today() && (
              <Link to={`/daily/${today()}`} className="btn ghost sm">
                Today
              </Link>
            )}
            <Link
              to={`/daily/${addDays(date, -1)}`}
              className="icon-btn"
              aria-label="Previous day"
            >
              <Icon name="chevronLeft" size={18} />
            </Link>
            <Link
              to={`/daily/${addDays(date, 1)}`}
              className="icon-btn"
              aria-label="Next day"
            >
              <Icon name="chevronRight" size={18} />
            </Link>
          </>
        }
      />
      <NoteEditor
        key={date}
        value={data.body}
        onSave={(body) =>
          act({ path: `/api/daily/${date}`, method: "PUT", body: { body } })
        }
        foldKey={`daily:${date}`}
        placeholder="Write about the day"
        minHeight={300}
      />
    </div>
  );
}

/** Follows a [[link]] to whatever it names. */
export function GoPage() {
  const { text } = useParams();
  const nav = useNavigate();
  const act = useAct();
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    void resolveTarget(text ?? "").then((to) =>
      to ? nav(to, { replace: true }) : setMissing(true),
    );
  }, [text, nav]);
  if (!missing) return null;
  return (
    <div className="page narrow">
      <p className="muted">Nothing is called “{text}” yet.</p>
      <div className="field-row">
        <button
          className="btn primary"
          onClick={async () => {
            const id = newId();
            void act({
              path: "/api/notes",
              body: { id, kind: "note", title: text },
            }).catch(() => {});
            nav(`/notes/${id}`, { replace: true });
          }}
        >
          Create a note called “{text}”
        </button>
      </div>
    </div>
  );
}
