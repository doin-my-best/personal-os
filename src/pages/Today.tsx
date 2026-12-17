import { toBody } from '../lib/toBody';
import { NoteTips } from '../components/NoteTips';
import { GettingStarted } from '../features/gettingstarted/GettingStarted';
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { type TodayData, addDays, api, parseDate, patchItem, today, useAct, useApi } from '../api';
import { useQueryClient } from '@tanstack/react-query';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { AddTask, ItemList } from '../components/Items';
import { NoteEditor } from '../components/NoteEditor';
import { Schedule, UpNext } from '../components/Schedule';
import { type ModuleSize, TILE_WIDTH, TODAY_MODULES, type TodayModule, type TodaySlot, type Settings, SIZED_MODULES, sizeOf, todayLayout, useSettings, useTaskOptions, widthOf } from '../settings';
import { FEATURES, featureOfTile, useFeatures } from '../features/registry';
import type { IconName } from '../components/Icon';
import '../features/widgets/tiles.css';
import { HalfTile, SHORTCUT_META } from '../features/widgets/Widgets';
import { DaybreakCard } from '../features/daybreak/Daybreak';
import { SHORTCUTS, type ShortcutId } from '../settings';
import { useIsMobile, useMedia, useUI } from '../ui';
import { CatchUpLine } from '../features/catchup';
import { RecapLine } from '../features/recap';
import { TodayWidget } from '../features/widgets/Widgets';
import { HabitOrbs } from '../features/habits/HabitsPanel';
import { WeatherModule } from '../features/weather/Weather';

/** "Good morning, Sam": a hello on Today once you've told it your name. */
function greeting(name: string) {
  const h = new Date().getHours();
  const part = h < 5 ? 'Hi' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  return `${part}, ${name.split(' ')[0]}`;
}

export function TodayPage() {
  const d = today();
  const { data } = useApi<TodayData>('/api/today', ['today', d]);
  const { data: settings } = useSettings();
  const mobile = useIsMobile();
  const wide = useMedia('(min-width: 1024px)');
  const [showDone, setShowDone] = useState(false);
  const nav = useNavigate();
  const date = parseDate(d);
  const layout = todayLayout(settings?.todayModules);
  const feats = useFeatures();
  const act = useAct();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const qc = useQueryClient();
  // Just opening Add or Edit counts for "Make Today your own" in Getting started.
  const tinker = (open: (v: boolean) => void) => {
    open(true);
    const gs = qc.getQueryData<{ show?: boolean; steps?: { today?: boolean } }>(['getting-started']);
    if (gs?.show && !gs.steps?.today)
      void api('/api/getting-started/seen/today', { method: 'POST' })
        .then(() => qc.invalidateQueries({ queryKey: ['getting-started'] }))
        .catch(() => {});
  };
  const [choosing, setChoosing] = useState(false);
  const [counter, setCounter] = useState<'countdown' | 'countup' | null>(null);
  useEffect(() => {
    const open = (e: Event) => setCounter((e as CustomEvent<'countdown' | 'countup'>).detail);
    window.addEventListener('dmb:counter', open);
    return () => window.removeEventListener('dmb:counter', open);
  }, []);
  // A tile belongs to a feature; a feature that's off takes its tiles with it.
  const allowed = (id: TodayModule) => {
    const f = featureOfTile(id);
    return !f || feats.on(f);
  };
  // With the sidebar showing, it, search, and the New button already do what Shortcuts does, so it stays on phones.
  const shown = layout.filter((m) => m.on && allowed(m.id) && !(!mobile && m.id === 'shortcuts')).map((m) => m.id);
  const saveLayout = (next: TodaySlot[]) => act({ path: '/api/settings', method: 'PATCH', body: { todayModules: next } });
  const update = (id: TodayModule, patch: Partial<TodaySlot>) => saveLayout(layout.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  const ui = useUI();
  // Taking a tile off says so, with a way to bring it right back.
  const remove = (id: TodayModule) => {
    void update(id, { on: false });
    ui.toast(`${TODAY_MODULES[id]} is off Today`, { label: 'Undo', run: () => void update(id, { on: true }) });
  };
  // Tiles just added: they stay listed as Added in the sheet, and glow for a moment once it closes.
  const [added, setAdded] = useState<TodayModule[]>([]);
  const [glow, setGlow] = useState<TodayModule[]>([]);
  const closeAdding = () => {
    setAdding(false);
    if (!added.length) return;
    setGlow(added);
    window.setTimeout(() => setGlow([]), 1800);
    // A tile with nothing in it today stays tucked away, so say where it went rather than leave it a mystery.
    const quiet = added.filter((id) => (rows[id] ?? 0) === 0);
    if (quiet.length)
      ui.toast(
        quiet.length === 1
          ? `${TODAY_MODULES[quiet[0]]} is on Today. It shows up when there’s something in it.`
          : `${quiet.map((id) => TODAY_MODULES[id]).join(', ')} are on Today. They show up when there’s something in them.`,
      );
    else {
      const first = document.querySelector(`.today-tile[data-id="${added[0]}"]`);
      first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setAdded([]);
  };
  // Drag to rearrange while editing: the tiles reflow as you go, and the new order saves when you let go.
  const [preview, setPreview] = useState<TodayModule[] | null>(null);
  const dropOrder = (order: TodayModule[]) => {
    const set = new Set(order);
    let k = 0;
    const byId = new Map(layout.map((m) => [m.id, m]));
    // The tiles on screen take their new order; tiles that are off keep their places.
    void saveLayout(layout.map((m) => (set.has(m.id) ? (byId.get(order[k++]) ?? m) : m)));
  };
  // On a wide screen the schedule has its own column; otherwise it takes its place in the order.
  const side = wide && shown.includes('schedule');
  const main = side ? shown.filter((id) => id !== 'schedule') : shown;
  const ordered = preview && preview.length === main.length ? preview : main;
  // Today's Daybreak picks get a star and lead the list.
  const picks = settings?.daybreak?.date === d ? settings.daybreak.picks : [];
  const stars = picks.length ? new Set(picks) : undefined;
  const picksFirst = stars && data ? [...data.items.filter((i) => stars.has(i.id)), ...data.items.filter((i) => !stars.has(i.id))] : (data?.items ?? []);
  // A full day (Settings › Tasks): past the limit, a quiet offer to move the unstarred ones along, and the list folds.
  const fullAt = useTaskOptions().fullDay;
  const [showAll, setShowAll] = useState(false);
  const [kept, setKept] = useState(() => {
    try {
      return localStorage.getItem('dmb-full-kept') === d;
    } catch {
      return false;
    }
  });
  const full = !!fullAt && picksFirst.length > fullAt;
  const visible = full && !showAll ? picksFirst.slice(0, fullAt) : picksFirst;
  // What the offer would move: due today, not starred, and not something you've started ahead of its date.
  // Everything due today (sub-tasks too); what the offer moves is whatever isn't starred, or what you leave unchecked.
  const dueToday = picksFirst.filter((t) => t.dueDate === d);
  const movable = dueToday.filter((t) => !stars?.has(t.id));
  const starredAny = dueToday.some((t) => stars?.has(t.id));
  const [pickingStays, setPickingStays] = useState(false);
  const [staying, setStaying] = useState<Set<string>>(new Set());
  const moveAlong = async (list = movable) => {
    setPickingStays(false);
    const tmw = addDays(d, 1);
    try {
      await Promise.all(list.map((t) => act(patchItem(t, { dueDate: tmw }))));
      ui.toast(`Moved ${list.length} to tomorrow`, { label: 'Undo', run: () => void Promise.all(list.map((t) => act(patchItem(t, { dueDate: d })))) });
    } catch (e) {
      ui.toast((e as Error).message);
    }
  };
  const keep = () => {
    setKept(true);
    try {
      localStorage.setItem('dmb-full-kept', d);
    } catch {
      /* the choice still holds for this visit */
    }
  };
  // Each tile reports how tall its content is (0 when it has nothing to show today).
  const [rows, setRows] = useState<Partial<Record<TodayModule, number>>>({});
  const report = useCallback((id: TodayModule, n: number) => setRows((p) => (p[id] === n ? p : { ...p, [id]: n })), []);
  const slotOf = (id: TodayModule) => layout.find((m) => m.id === id) ?? { id, on: true };
  // On a phone every tile spans the full width; half tiles pair up side by side on bigger screens.
  const widthHere = (id: TodayModule): 'half' | 'full' => (mobile ? 'full' : widthOf(slotOf(id)));
  // Tiles are as tall as what's in them. No holes: half tiles pair up side by side (the row takes the taller one's
  // height), and a half tile with no partner next to it spreads across the row.
  const fit: Partial<Record<TodayModule, { w: 'half' | 'full' }>> = {};
  {
    // Pairs are worked out from the tiles that show, the same in edit mode as out of it, so tiles keep their
    // shapes while you arrange them. Empty ones (only shown while editing) take a row of their own.
    const seen = ordered.filter((id) => (rows[id] ?? 1) > 0);
    for (let i = 0; i < seen.length; i++) {
      const id = seen[i];
      const next = seen[i + 1];
      if (widthHere(id) === 'half' && next && widthHere(next) === 'half') {
        fit[id] = { w: 'half' };
        fit[next] = { w: 'half' };
        i++;
      } else fit[id] = { w: 'full' };
    }
    if (editing) for (const id of ordered) fit[id] ??= { w: 'full' };
  }
  // While editing: press and hold (or drag with a mouse) to move a tile; a plain tap opens its sheet.
  const [tapped, setTapped] = useState<TodayModule | null>(null);
  const drag = useTileDrag(
    editing,
    ordered,
    setPreview,
    (o) => {
      dropOrder(o);
      setPreview(null);
    },
    setTapped,
  );

  const render = (id: TodayModule) => {
    if (id === 'weather') return settings ? <WeatherModule settings={settings} size={sizeOf(layout, 'weather')} /> : null;
    if (!data) return null;
    switch (id) {
      case 'schedule':
        return mobile ? <UpNext meetings={data.meetings} date={d} /> : <Schedule meetings={data.meetings} date={d} />;
      case 'tasks':
        return (
          <section className="section panel">
            <h2 className="h2">
              Today <span className="count">{data.items.length}</span>
            </h2>
            {full && !kept && movable.length > 0 && (
              <div className="full-day" role="status">
                {/* With stars, the unstarred ones are the obvious ones to move. With none, it just asks, and you pick
                    the ones to move from little pills. */}
                <span>
                  {picksFirst.length} tasks? That’s a full day. Cut yourself some slack and{' '}
                  {starredAny
                    ? `move the ${movable.length} unstarred one${movable.length === 1 ? '' : 's'} to tomorrow?`
                    : 'move a few to tomorrow?'}
                </span>
                {!pickingStays && (
                  <span className="full-day-actions">
                    {starredAny && (
                      <button type="button" className="btn sm" onClick={() => void moveAlong()}>
                        Move {movable.length} to tomorrow
                      </button>
                    )}
                    <button
                      type="button"
                      className={`btn ${starredAny ? 'ghost ' : ''}sm`}
                      onClick={() => {
                        setStaying(new Set(starredAny ? movable.map((t) => t.id) : []));
                        setPickingStays(true);
                      }}
                    >
                      Choose
                    </button>
                    <button type="button" className="btn ghost sm" onClick={keep}>
                      Keep them
                    </button>
                  </span>
                )}
                {pickingStays && (
                  <div className="full-day-pick">
                    <p className="small muted">Tap the ones to move.</p>
                    <div className="fd-pills" role="group" aria-label="Move to tomorrow">
                      {dueToday.map((t) => {
                        const on = staying.has(t.id);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            className={`fd-pill${on ? ' on' : ''}`}
                            aria-pressed={on}
                            onClick={() =>
                              setStaying((s0) => {
                                const n = new Set(s0);
                                if (n.has(t.id)) n.delete(t.id);
                                else n.add(t.id);
                                return n;
                              })
                            }
                          >
                            <span className="fd-pill-t">{t.title}</span>
                            {on && <Icon name="chevron" size={13} />}
                          </button>
                        );
                      })}
                    </div>
                    <span className="full-day-actions">
                      <button
                        type="button"
                        className="btn sm primary"
                        disabled={staying.size === 0}
                        onClick={() => void moveAlong(dueToday.filter((t) => staying.has(t.id)))}
                      >
                        {staying.size ? `Move ${staying.size} to tomorrow` : 'Move to tomorrow'}
                      </button>
                      <button type="button" className="btn ghost sm" onClick={() => setPickingStays(false)}>
                        Cancel
                      </button>
                    </span>
                  </div>
                )}
              </div>
            )}
            {(() => {
              // Two quiet groups when there are both: what's due today, then what you've started ahead of its due date.
              const ahead = visible.filter((t) => t.startDate && t.dueDate && t.dueDate > d);
              const due = visible.filter((t) => !ahead.includes(t));
              if (!ahead.length || !due.length) return <ItemList items={visible} stars={stars} showDate={false} reorderable requireArea />;
              return (
                <>
                  <h3 className="today-group">Due today</h3>
                  <ItemList items={due} stars={stars} showDate={false} reorderable requireArea />
                  <h3 className="today-group">In progress</h3>
                  <ItemList items={ahead} stars={stars} showDate={false} reorderable requireArea />
                </>
              );
            })()}
            {full && (
              <button type="button" className="show-more" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Show fewer' : `Show ${picksFirst.length - fullAt} more`}
              </button>
            )}
            {!data.items.length && <p className="empty">Nothing on today. Enjoy the room to breathe, or add something below.</p>}
            <AddTask defaults={{ dueDate: d }} placeholder="Add a task" requireArea />
          </section>
        );
      case 'done':
        return data.done.length ? (
          <section className="section panel">
            <button className="h2" onClick={() => setShowDone((s) => !s)} aria-expanded={showDone}>
              Done today <span className="count">{data.done.length}</span>
              <Icon name="chevron" size={14} className={showDone ? 'rot' : ''} />
            </button>
            {showDone && <ItemList items={data.done} showDate={false} />}
          </section>
        ) : null;
      case 'daily':
        return <DailyNote key={d} body={data.daily.body} date={d} />;
      case 'habits':
        return <HabitOrbs habits={data.habits} date={d} />;
      default:
        return <TodayWidget id={id} data={data} wide={(fit[id]?.w ?? widthHere(id)) === 'full'} />;
    }
  };

  return (
    <div className="page">
      <PageHeader
        title={date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}
        eyebrow={settings?.name ? greeting(settings.name) : undefined}
        // The time on the day line opens the day view; "from" lets its close button step back here.
        onDayTime={() => nav(`/day/${d}`, { state: { from: 'today' } })}
        aside={
          /* catch-up line mounts here */
          <>
            <CatchUpLine />
            <RecapLine />
          </>
        }
      />

      <GettingStarted nudge={data ? `${data.items.length}:${data.done.length}` : ''} />
      <DaybreakCard />
      {editing && <p className="small muted tile-hint">Hold a tile to move it. Tap it for its size.</p>}
      <div className={`today-grid${side ? '' : ' solo'}`}>
        <div className={`today-main today-tiles${editing ? ' editing' : ''}`} {...drag}>
          {ordered.map((id) => {
            const w = widthHere(id);
            return (
              <Tile
                key={id}
                id={id}
                w={w}
                shown={fit[id]?.w ?? w}
                placed={!!fit[id]}
                grows={GROWS.has(id)}
                onRows={report}
                editing={editing}
                label={TODAY_MODULES[id]}
                onWidth={TILE_WIDTH[id].fixed || mobile ? undefined : (nw) => update(id, { w: nw })}
                size={SIZED_MODULES[id] ? sizeOf(layout, id) : undefined}
                onShape={(nw, ns) => update(id, { ...(nw ? { w: nw } : {}), ...(ns ? { size: ns } : {}) })}
                fresh={glow.includes(id)}
                onRemove={() => remove(id)}
                onChoose={id === 'shortcuts' ? () => setChoosing(true) : id === 'countdown' || id === 'countup' ? () => setCounter(id) : undefined}
              >
                {render(id)}
              </Tile>
            );
          })}
          {/* Two equal buttons: add a tile, or arrange the ones you have. */}
          <div className="today-tile full bare tile-add-row">
            <button type="button" className="tile-add" onClick={() => tinker(setAdding)}>
              <Icon name="tilesPlus" size={17} /> Add to Today
            </button>
            {!editing && (
              <button type="button" className="tile-add" onClick={() => tinker(setEditing)}>
                <Icon name="arrange" size={17} /> Edit
              </button>
            )}
          </div>
          {/* A quiet nudge at the end of your day: Settings is where the app becomes yours. */}
          {!editing && (
            <Link to="/settings" className="today-tile full bare make-yours" data-grow>
              <Icon name="settings" size={17} />
              <span>Change how this looks and works</span>
              <Icon name="chevron" size={14} className="faint" />
            </Link>
          )}
        </div>
        {side && <aside className="today-side">{render('schedule')}</aside>}
      </div>
      {/* While editing, Done floats above everything, so you can finish from anywhere on the page. */}
      {editing && (
        <button type="button" className="tile-done" onClick={() => setEditing(false)}>
          <Icon name="check" size={16} /> Done
        </button>
      )}
      {tapped && editing && (
        <TileSheet
          id={tapped}
          w={widthHere(tapped)}
          size={SIZED_MODULES[tapped] ? sizeOf(layout, tapped) : undefined}
          canWidth={!TILE_WIDTH[tapped].fixed && !mobile}
          onShape={(nw, ns) => update(tapped, { ...(nw ? { w: nw } : {}), ...(ns ? { size: ns } : {}) })}
          onChoose={
            tapped === 'shortcuts'
              ? () => (setTapped(null), setChoosing(true))
              : tapped === 'countdown' || tapped === 'countup'
                ? () => (setTapped(null), setCounter(tapped))
                : undefined
          }
          onRemove={() => (remove(tapped), setTapped(null))}
          onClose={() => setTapped(null)}
        />
      )}
      {choosing && <ChooseShortcuts onClose={() => setChoosing(false)} />}
      {counter && <CounterEditor kind={counter} onClose={() => setCounter(null)} />}
      {adding && (
        <AddToToday
          layout={layout}
          allowed={allowed}
          onToggle={(id, on) => {
            void update(id, { on });
            setAdded((a) => (on ? (a.includes(id) ? a : [...a, id]) : a.filter((x) => x !== id)));
          }}
          onClose={closeAdding}
        />
      )}
    </div>
  );
}

/* ---------- Tiles: Today as a two-column grid of half and full width tiles ---------- */

/** Tiles that grow with their contents; the rest stop at a comfortable height and fade out if there's more. */
const GROWS = new Set<TodayModule>(['tasks', 'schedule', 'done', 'daily']);
const CAP = 300;

/** A tiny picture of a tile's shape: a grid of small squares with its footprint filled in. */
function Pictogram({ w, tall, big }: { w: 'half' | 'full'; tall?: boolean; big?: boolean }) {
  const cols = w === 'full' ? 4 : 2;
  const rows = tall ? 3 : 2;
  return (
    <svg width={big ? 55 : 22} height={big ? 40 : 16} viewBox="0 0 22 16" aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => {
        const c = i % 4;
        const r = Math.floor(i / 4);
        const fill = c < cols && r < rows;
        return <rect key={i} x={c * 5.5 + 0.5} y={r * 5.5 + 0.25} width="4.5" height="4.5" rx="1.1" fill="currentColor" opacity={fill ? 1 : 0.22} />;
      })}
    </svg>
  );
}

/** The shapes a tile can take: half or full width (if it can change), short or tall (if it has sizes). */
function shapes(canWidth: boolean, canSize: boolean, w: 'half' | 'full') {
  const widths = canWidth ? (['half', 'full'] as const) : [w];
  const sizes = canSize ? (['1x', '2x'] as const) : [undefined];
  return widths.flatMap((ww) => sizes.map((ss) => ({ w: ww as 'half' | 'full', s: ss as ModuleSize | undefined, label: `${ww === 'half' ? 'Half' : 'Full'} width${ss ? (ss === '2x' ? ', tall' : ', short') : ''}`, short: `${ww === 'half' ? 'Half' : 'Full'}${ss === '2x' ? ', tall' : ''}` })));
}

type DragState = { id: TodayModule; el: HTMLElement; x: number; y: number; gx: number; gy: number; started: boolean; timer: number; touch: boolean };

/**
 * Drag tiles to rearrange them while editing. With a mouse, drag right away; on a touchscreen, press and hold a
 * moment first, so scrolling still works. The tile follows your finger and the others make room as you go.
 */
function useTileDrag(enabled: boolean, order: TodayModule[], onPreview: (o: TodayModule[]) => void, onDrop: (o: TodayModule[]) => void, onTap: (id: TodayModule) => void) {
  const st = useRef<DragState | null>(null);
  const live = useRef(order);
  live.current = order;
  const place = () => {
    const d = st.current;
    if (!d?.started) return;
    d.el.style.transform = 'none';
    const r = d.el.getBoundingClientRect();
    d.el.style.transform = `translate(${d.x - d.gx - r.left}px, ${d.y - d.gy - r.top}px) scale(1.03)`;
  };
  useLayoutEffect(place, [order]);
  useEffect(() => {
    // Once a drag starts, the page holds still under your finger.
    const block = (e: TouchEvent) => {
      if (st.current?.started) e.preventDefault();
    };
    document.addEventListener('touchmove', block, { passive: false });
    return () => document.removeEventListener('touchmove', block);
  }, []);
  const begin = () => {
    const d = st.current;
    if (!d) return;
    d.started = true;
    d.el.classList.add('dragging');
    navigator.vibrate?.(8);
    place();
  };
  const end = (drop: boolean) => {
    const d = st.current;
    if (!d) return;
    clearTimeout(d.timer);
    st.current = null;
    if (!d.started) {
      if (drop) onTap(d.id);
      return;
    }
    d.el.classList.remove('dragging');
    d.el.style.transform = '';
    if (drop) onDrop(live.current);
  };
  if (!enabled) return {};
  return {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      const t = e.target as HTMLElement;
      if (t.closest('button, a, input, textarea')) return;
      const el = t.closest<HTMLElement>('.today-tile[data-id]');
      if (!el) return;
      const r = el.getBoundingClientRect();
      const touch = e.pointerType !== 'mouse';
      st.current = { id: el.dataset.id as TodayModule, el, x: e.clientX, y: e.clientY, gx: e.clientX - r.left, gy: e.clientY - r.top, started: false, timer: 0, touch };
      e.currentTarget.setPointerCapture(e.pointerId);
      if (touch) st.current.timer = window.setTimeout(begin, 280);
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const d = st.current;
      if (!d) return;
      if (!d.started) {
        const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y);
        if (d.touch) {
          if (moved > 8) end(false);
          return;
        }
        if (moved < 4) return;
        begin();
      }
      d.x = e.clientX;
      d.y = e.clientY;
      // The tile under the finger (the dragged one lets the pointer through while it moves).
      const over = document.elementFromPoint(d.x, d.y)?.closest<HTMLElement>('.today-tile[data-id]');
      const target = over?.dataset.id as TodayModule | undefined;
      if (target && over && target !== d.id) {
        const cur = live.current;
        // Only once you're past the middle of the tile you're moving onto, so tiles don't bounce back and forth.
        const r = over.getBoundingClientRect();
        const fy = (d.y - r.top) / r.height;
        const at = over.classList.contains('full') ? fy : (fy + (d.x - r.left) / r.width) / 2;
        const earlier = cur.indexOf(d.id) > cur.indexOf(target);
        if (earlier ? at > 0.5 : at < 0.5) {
          place();
          return;
        }
        const next = cur.filter((x) => x !== d.id);
        const i = next.indexOf(target);
        next.splice(cur.indexOf(d.id) < cur.indexOf(target) ? i + 1 : i, 0, d.id);
        if (next.join() !== cur.join()) {
          onPreview(next);
          return;
        }
      }
      place();
    },
    onPointerUp: () => end(true),
    onPointerCancel: () => end(false),
  };
}

/** One tile: as tall as its content (most stop at a cap), measured so an empty one can step out of the way. */
function Tile(props: {
  id: TodayModule;
  /** The width you picked, and the width it shows at (a half tile with no partner spreads across the row). */
  w: 'half' | 'full';
  shown: 'half' | 'full';
  /** Whether it has a place in the grid (false while it has nothing to show). */
  placed: boolean;
  grows: boolean;
  onRows: (id: TodayModule, n: number) => void;
  bare?: boolean;
  editing: boolean;
  label: string;
  onWidth?: (w: 'half' | 'full') => void;
  size?: ModuleSize;
  onShape: (w?: 'half' | 'full', s?: ModuleSize) => void;
  onRemove: () => void;
  onChoose?: () => void;
  /** Just added: a soft glow so it's easy to spot. */
  fresh?: boolean;
  children: ReactNode;
}) {
  const [height, setHeight] = useState(0);
  // A callback ref, so the tile starts measuring whenever its content shows up (not just on first mount).
  const ro = useRef<ResizeObserver | null>(null);
  const inner = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect();
    ro.current = null;
    if (!el) return;
    const fit = () => setHeight(el.offsetHeight);
    fit();
    ro.current = new ResizeObserver(fit);
    ro.current.observe(el);
  }, []);
  // Nothing to show today (no content, or a card that stays out of the way): hidden, or a placeholder while editing.
  const empty = !props.children || height === 0;
  const need = empty ? (props.editing ? 60 : 0) : height;
  const { onRows, id } = props;
  // Reports what it has to show (not the edit-mode placeholder), so tiles pair the same in and out of editing.
  const shows = empty ? 0 : height;
  useEffect(() => onRows(id, shows), [onRows, id, shows]);
  if (!props.children && !props.editing) return null;
  // A tile with nothing to show today stays mounted but out of the way, so it notices when it has something.
  const hidden = !props.placed;
  return (
    <div
      data-id={props.id}
      className={`today-tile ${props.shown}${props.bare ? ' bare' : ''}${hidden ? ' tile-hidden' : ''}${!props.grows && need > CAP ? ' clipped' : ''}${props.grows ? '' : ' capped'}${props.fresh ? ' tile-fresh' : ''}`}
      aria-hidden={hidden || undefined}
    >
      <div ref={inner} className="tile-in">
        <HalfTile.Provider value={props.shown === 'half'}>{props.children}</HalfTile.Provider>
      </div>
      {empty && props.editing && (
        <div className="section panel tile-empty">
          {props.label}
          <span className="small muted">Shows up when there’s something to show</span>
        </div>
      )}
      {props.editing && (
        <>
          <button type="button" className="tile-x" onClick={props.onRemove} aria-label={`Take ${props.label} off Today`}>
            <Icon name="minus" size={14} stroke={2.4} />
          </button>
        </>
      )}
    </div>
  );
}

/** What each tile is, for the Add to Today sheet. */
const TILE_INFO: Record<TodayModule, { icon: IconName; blurb: string }> = {
  weather: { icon: 'cloudSun', blurb: 'Now and later today' },
  schedule: { icon: 'calendar', blurb: 'Up next, or the whole day' },
  tasks: { icon: 'tasks', blurb: 'What’s on for today' },
  done: { icon: 'check', blurb: 'What you’ve finished' },
  daily: { icon: 'notes', blurb: 'Today’s note' },
  habits: { icon: 'leaf', blurb: 'Check off your habits' },
  notes: { icon: 'notes', blurb: 'Notes you touched lately' },
  recap: { icon: 'sparkle', blurb: 'Your week so far' },
  people: { icon: 'cake', blurb: 'Birthdays coming up' },
  hobbies: { icon: 'hobbies', blurb: 'What’s up next' },
  catchup: { icon: 'review', blurb: 'Things from earlier' },
  upcoming: { icon: 'calendar', blurb: 'The next few days' },
  keepintouch: { icon: 'heart', blurb: 'Someone to reach out to' },
  shortcuts: { icon: 'bolt', blurb: 'One row of quick jumps' },
  countdown: { icon: 'calendar', blurb: 'Days until something you’re looking forward to' },
  countup: { icon: 'flag', blurb: 'Days since a fresh start' },
};

function AddToToday({
  layout,
  allowed,
  onToggle,
  onClose,
}: {
  layout: TodaySlot[];
  allowed: (id: TodayModule) => boolean;
  onToggle: (id: TodayModule, on: boolean) => void;
  onClose: () => void;
}) {
  const tap = useFreshTapGuard();
  const feats = useFeatures();
  // A switch for every tile: on means it's on Today. The order is set when the sheet opens (what you can add
  // first, then what's already there) and holds still while you flip switches, so nothing jumps around.
  const [order] = useState(() => {
    const ok = layout.filter((m) => allowed(m.id));
    return { off: ok.filter((m) => !m.on).map((m) => m.id), on: ok.filter((m) => m.on).map((m) => m.id) };
  });
  const isOn = (id: TodayModule) => !!layout.find((m) => m.id === id)?.on;
  const sleeping = FEATURES.filter((f) => !feats.on(f.id));
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const row = (id: TodayModule) => {
    const on = isOn(id);
    return (
      <li key={id} className={`row tile-choice${on ? ' on' : ''}`}>
        <Icon name={TILE_INFO[id].icon} size={18} />
        <span className="person-main">
          <span className="row-title">{TODAY_MODULES[id]}</span>
          <span className="small muted">{TILE_INFO[id].blurb}</span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={`${TODAY_MODULES[id]} on Today`}
          className={`switch${on ? ' on' : ''}`}
          onClick={() => onToggle(id, !on)}
        >
          <span />
        </button>
      </li>
    );
  };
  return toBody(
    <div className="tile-sheet-back" onClick={() => tap.settled() && onClose()} onClickCapture={tap.guard}>
      <div className="tile-sheet" role="dialog" aria-label="Add to Today" onClick={(e) => e.stopPropagation()}>
        <div className="tile-sheet-head">
          <h2 className="h2">Add to Today</h2>
          <button type="button" className="btn sm primary" onClick={onClose}>
            Done
          </button>
        </div>
        {order.off.length > 0 && <ul className="rows">{order.off.map(row)}</ul>}
        {order.on.length > 0 && (
          <>
            <p className="tile-sheet-label">Already on Today</p>
            <ul className="rows">{order.on.map(row)}</ul>
          </>
        )}
        {sleeping.length > 0 && (
          <p className="small muted tile-sheet-more">
            More to add when you turn on {sleeping.map((f) => f.name).join(', ')} in <Link to="/settings/features" onClick={onClose}>Settings › Features</Link>.
          </p>
        )}
      </div>
    </div>
  );
}

/** A tile's sheet while editing: its shapes as larger pictures, then Choose (where it has one) and Remove. */
function TileSheet(props: {
  id: TodayModule;
  w: 'half' | 'full';
  size?: ModuleSize;
  canWidth: boolean;
  onShape: (w?: 'half' | 'full', s?: ModuleSize) => void;
  onChoose?: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const opts = shapes(props.canWidth, !!props.size, props.w);
  const { onClose } = props;
  // The tap that opened the sheet also sends a click a moment later; it shouldn't close it straight away.
  const opened = useRef(Date.now());
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return toBody(
    <div className="tile-sheet-back" onClick={() => Date.now() - opened.current > 450 && onClose()}>
      <div className="tile-sheet" role="dialog" aria-label={TODAY_MODULES[props.id]} onClick={(e) => e.stopPropagation()}>
        <div className="tile-sheet-head">
          <h2 className="h2">{TODAY_MODULES[props.id]}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        {opts.length > 1 && (
          <div className="shape-pick" role="group" aria-label="Size">
            {opts.map((o) => {
              const on = o.w === props.w && (!props.size || o.s === props.size);
              return (
                <button key={o.label} type="button" className={on ? 'on' : ''} onClick={() => props.onShape(o.w, o.s)} aria-pressed={on}>
                  <Pictogram w={o.w} tall={o.s === '2x'} big />
                  <span>{o.short}</span>
                </button>
              );
            })}
          </div>
        )}
        <div className="tile-sheet-actions">
          {props.onChoose && (
            <button type="button" className="btn" onClick={props.onChoose}>
              {props.id === 'shortcuts' ? 'Choose shortcuts' : 'Change name and date'}
            </button>
          )}
          <button type="button" className="btn ghost" onClick={props.onRemove}>
            Take off Today
          </button>
        </div>
      </div>
    </div>
  );
}

/** Pick the four shortcuts, in the order you tap them. */
function ChooseShortcuts({ onClose }: { onClose: () => void }) {
  const tap = useFreshTapGuard();
  const { on, settings } = useFeatures();
  const act = useAct();
  const saved = (settings?.shortcuts ?? ['search', 'newnote', 'groceries', 'breather']) as ShortcutId[];
  const [picked, setPicked] = useState<ShortcutId[]>(saved);
  const all = (Object.keys(SHORTCUTS) as ShortcutId[]).filter((k) => {
    const f = SHORTCUT_META[k].feature;
    return !f || on(f);
  });
  const shown = picked.filter((k) => all.includes(k));
  const toggle = (k: ShortcutId) => {
    // Always at least one, never more than four.
    const next = shown.includes(k) ? (shown.length > 1 ? shown.filter((x) => x !== k) : shown) : shown.length < 4 ? [...shown, k] : shown;
    setPicked(next);
    void act({ path: '/api/settings', method: 'PATCH', body: { shortcuts: next } });
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return toBody(
    <div className="tile-sheet-back" onClick={() => tap.settled() && onClose()} onClickCapture={tap.guard}>
      <div className="tile-sheet" role="dialog" aria-label="Choose shortcuts" onClick={(e) => e.stopPropagation()}>
        <div className="tile-sheet-head">
          <h2 className="h2">Shortcuts</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <p className="small muted">{shown.length < 4 ? 'Pick one to four, in the order you want them. They share the row equally.' : 'That’s four. Tap one to take it off, then pick another.'}</p>
        <div className="shortcut-pick">
          {all.map((k) => {
            const n = shown.indexOf(k);
            return (
              <button key={k} type="button" className={n >= 0 ? 'on' : ''} onClick={() => toggle(k)} aria-pressed={n >= 0}>
                <Icon name={SHORTCUT_META[k].icon} size={22} />
                <span>{SHORTCUTS[k]}</span>
                {n >= 0 && <b>{n + 1}</b>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Name a countdown or count up and pick its day. */
/**
 * On a phone, the tap that opens a sheet also sends a click a moment later, and that click lands on whatever
 * the sheet just put under your finger. For the first moment, clicks are swallowed.
 */
function useFreshTapGuard(ms = 450) {
  const opened = useRef(Date.now());
  const settled = () => Date.now() - opened.current > ms;
  const guard = (e: { preventDefault: () => void; stopPropagation: () => void }) => {
    if (settled()) return;
    e.preventDefault();
    e.stopPropagation();
  };
  return { settled, guard };
}

function CounterEditor({ kind, onClose }: { kind: 'countdown' | 'countup'; onClose: () => void }) {
  const { data: settings } = useSettings();
  const act = useAct();
  const saved = settings?.counters?.[kind];
  const [label, setLabel] = useState(saved?.label ?? '');
  const [date, setDate] = useState(saved?.date ?? '');
  const up = kind === 'countup';
  const { settled, guard } = useFreshTapGuard();
  // Clearing takes two taps, so one stray tap can't wipe it.
  const [sure, setSure] = useState(false);
  const save = (next: Settings['counters']) => {
    void act({ path: '/api/settings', method: 'PATCH', body: { counters: next } });
    onClose();
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return toBody(
    <div className="tile-sheet-back" onClick={() => settled() && onClose()}>
      <form
        onClickCapture={guard}
        className="tile-sheet counter-editor"
        role="dialog"
        aria-label={up ? 'Count up' : 'Countdown'}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (!date) return;
          // A countdown remembers when it started, so its squares can shade in as the days go by.
          const from = !up ? (saved?.date === date && saved?.from ? saved.from : today()) : undefined;
          save({ ...(settings?.counters ?? {}), [kind]: { label: label.trim(), date, ...(from ? { from } : {}) } });
        }}
      >
        <div className="tile-sheet-head">
          <h2 className="h2">{up ? 'Count up' : 'Countdown'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <p className="small muted">{up ? 'Counts the days since a fresh start. Moving the date is a fresh start too, never a broken streak.' : 'Counts the days until something you’re looking forward to.'}</p>
        <label className="counter-field">
          <span className="small muted">Name</span>
          <input className="input" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder={up ? 'Days strong' : 'Beach trip'} />
        </label>
        <label className="counter-field">
          <span className="small muted">{up ? 'Since' : 'Until'}</span>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <div className="counter-actions">
          {saved && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                if (!sure) return setSure(true);
                const rest = { ...(settings?.counters ?? {}) };
                delete rest[kind];
                save(rest);
              }}
            >
              {sure ? 'Tap again to clear' : 'Clear'}
            </button>
          )}
          <button type="submit" className="btn primary" disabled={!date}>
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

/** Today's daily note, edited right here. */
function DailyNote({ body, date }: { body: string; date: string }) {
  const act = useAct();
  return (
    <section className="section panel">
      <h2 className="h2 panel-head" style={{ marginBottom: 10 }}>
        Daily note
        <span className="grow" />
        <Link to={`/daily/${date}`} className="panel-act" aria-label="Open daily note full screen" title="Open full screen">
          <Icon name="expand" size={15} />
        </Link>
      </h2>
      <NoteTips body={body} />
      <NoteEditor
        value={body}
        onSave={(b, base) => act({ path: `/api/daily/${date}`, method: 'PUT', body: { body: b, base } })}
        foldKey={`daily:${date}`}
        placeholder="Write about the day"
        minHeight={110}
      />
    </section>
  );
}


