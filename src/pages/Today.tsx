import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { type TodayData, parseDate, today, useAct, useApi } from '../api';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { AddTask, ItemList } from '../components/Items';
import { NoteEditor } from '../components/OutlineEditor';
import { Schedule, UpNext } from '../components/Schedule';
import { TILE_WIDTH, TODAY_MODULES, type TodayModule, type TodaySlot, SIZED_MODULES, sizeOf, todayLayout, useSettings, widthOf } from '../settings';
import { FEATURES, featureOfTile, useFeatures } from '../features/registry';
import type { IconName } from '../components/Icon';
import '../features/widgets/tiles.css';
import { useUnread } from '../features/messages';
import { HalfTile, SHORTCUT_META } from '../features/widgets/Widgets';
import { SHORTCUTS, type ShortcutId } from '../settings';
import { useIsMobile, useMedia } from '../ui';
import { CatchUpLine } from '../features/catchup';
import { RecapLine } from '../features/recap';
import { TodayWidget } from '../features/widgets/Widgets';
import { HabitsPanel } from '../features/habits/HabitsPanel';
import { WeatherModule } from '../features/weather/Weather';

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
  const unread = useUnread();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [choosing, setChoosing] = useState(false);
  // A tile belongs to a feature; a feature that's off takes its tiles with it.
  const allowed = (id: TodayModule) => {
    const f = featureOfTile(id);
    return !f || feats.on(f);
  };
  const shown = layout.filter((m) => m.on && allowed(m.id)).map((m) => m.id);
  const [gridRef, row] = useGridRow();
  const saveLayout = (next: TodaySlot[]) => act({ path: '/api/settings', method: 'PATCH', body: { todayModules: next } });
  const update = (id: TodayModule, patch: Partial<TodaySlot>) => saveLayout(layout.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  const move = (id: TodayModule, dir: -1 | 1) => {
    const on = layout.filter((m) => m.on && allowed(m.id));
    const i = on.findIndex((m) => m.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= on.length) return;
    const a = layout.indexOf(on[i]);
    const b = layout.indexOf(on[j]);
    const next = layout.slice();
    [next[a], next[b]] = [next[b], next[a]];
    void saveLayout(next);
  };
  // On a wide screen the schedule has its own column; otherwise it takes its place in the order.
  const side = wide && shown.includes('schedule');
  const main = side ? shown.filter((id) => id !== 'schedule') : shown;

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
            <ItemList items={data.items} showDate={false} reorderable requireArea />
            {!data.items.length && <p className="empty">Nothing on today. Enjoy the room to breathe, or add something below.</p>}
            <AddTask defaults={{ dueDate: d }} placeholder="Add a task or event" requireArea events={{ date: d }} />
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
        return <HabitsPanel habits={data.habits} date={d} />;
      default:
        return <TodayWidget id={id} data={data} wide={widthOf(layout.find((m) => m.id === id) ?? { id }) === 'full'} />;
    }
  };

  return (
    <div className="page">
      <PageHeader
        title={date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}
        // The time on the day line opens the day view; "from" lets its close button step back here.
        onDayTime={() => nav(`/day/${d}`, { state: { from: 'today' } })}
        gear={unread ? `${unread} new ${unread === 1 ? 'message' : 'messages'}` : true}
        aside={
          /* catch-up line mounts here */
          <>
            <CatchUpLine />
            <RecapLine />
          </>
        }
      />

      <div className={`today-grid${side ? '' : ' solo'}`}>
        <div ref={gridRef} className={`today-main today-tiles${editing ? ' editing' : ''}`} style={{ ['--row' as string]: `${row}px` }}>
          {main.map((id, i) => {
            const slot = layout.find((m) => m.id === id) ?? { id, on: true };
            const w = widthOf(slot);
            return (
              <Tile
                key={id}
                w={w}
                row={row}
                bare={id === 'shortcuts'}
                editing={editing}
                label={TODAY_MODULES[id]}
                first={i === 0}
                last={i === main.length - 1}
                onMove={(d) => move(id, d)}
                onWidth={TILE_WIDTH[id].fixed ? undefined : () => update(id, { w: w === 'half' ? 'full' : 'half' })}
                onSize={SIZED_MODULES[id] ? () => update(id, { size: sizeOf(layout, id) === '1x' ? '2x' : '1x' }) : undefined}
                sizeLabel={sizeOf(layout, id) === '1x' ? 'Taller' : 'Shorter'}
                onRemove={() => update(id, { on: false })}
                onChoose={id === 'shortcuts' ? () => setChoosing(true) : undefined}
              >
                {render(id)}
              </Tile>
            );
          })}
          <div className="today-tile full bare tile-add-row" style={{ gridRowEnd: `span ${rowsFor(48, row, false)}` }}>
            <button type="button" className="tile-add" onClick={() => setAdding(true)}>
              <Icon name="plus" size={16} /> Add to Today
            </button>
            <button type="button" className="btn ghost sm" onClick={() => setEditing((e) => !e)} aria-pressed={editing}>
              {editing ? 'Done' : 'Edit'}
            </button>
          </div>
        </div>
        {side && <aside className="today-side">{render('schedule')}</aside>}
      </div>
      {choosing && <ChooseShortcuts onClose={() => setChoosing(false)} />}
      {adding && (
        <AddToToday
          layout={layout}
          allowed={allowed}
          onAdd={(id) => void update(id, { on: true })}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}

/* ---------- Tiles: Today as a two-column grid of half and full width tiles ---------- */

const GAP = 14;

/**
 * The grid is strict, like Control Center. A small square is a quarter of the width (two to a half tile), and a row
 * is half a square, so squares are two rows. Returns a ref for the grid and its row height in pixels.
 */
function useGridRow() {
  const [row, setRow] = useState(30);
  const ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect();
    if (!el) return;
    const fit = () => {
      const square = (el.clientWidth - 3 * GAP) / 4;
      setRow(Math.max(10, (square - GAP) / 2));
    };
    fit();
    ro.current = new ResizeObserver(fit);
    ro.current.observe(el);
  }, []);
  return [ref, row] as const;
}

/** Rows a tile needs for its content. Half tiles round up to whole squares, so neighbors line up. */
function rowsFor(height: number, row: number, half: boolean) {
  const n = Math.max(1, Math.ceil((height + GAP) / (row + GAP) - 0.02));
  return half ? n + (n % 2) : n;
}

function Tile(props: {
  w: 'half' | 'full';
  row: number;
  bare?: boolean;
  editing: boolean;
  label: string;
  first: boolean;
  last: boolean;
  onMove: (d: -1 | 1) => void;
  onWidth?: () => void;
  onSize?: () => void;
  sizeLabel: string;
  onRemove: () => void;
  onChoose?: () => void;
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
  const empty = !props.children;
  if (empty && !props.editing) return null;
  return (
    <div className={`today-tile ${props.w}${props.bare ? ' bare' : ''}`} style={{ gridRowEnd: `span ${rowsFor(height, props.row, props.w === 'half')}` }}>
      <div ref={inner} className="tile-in">
        <HalfTile.Provider value={props.w === 'half'}>
          {props.children ?? (
            <div className="section panel tile-empty">
              {props.label}
              <span className="small muted">Shows up when there’s something to show</span>
            </div>
          )}
        </HalfTile.Provider>
      </div>
      {props.editing && (
        <>
          <button type="button" className="tile-x" onClick={props.onRemove} aria-label={`Take ${props.label} off Today`}>
            <Icon name="minus" size={14} stroke={2.4} />
          </button>
          <div className="tile-tools" role="group" aria-label={`Arrange ${props.label}`}>
            <button type="button" onClick={() => props.onMove(-1)} disabled={props.first} aria-label={`Move ${props.label} earlier`}>
              <Icon name="arrowLeft" size={15} />
            </button>
            <button type="button" onClick={() => props.onMove(1)} disabled={props.last} aria-label={`Move ${props.label} later`}>
              <Icon name="arrowRight" size={15} />
            </button>
            {props.onWidth && (
              <button type="button" onClick={props.onWidth} aria-label={props.w === 'half' ? 'Make it full width' : 'Make it half width'}>
                {props.w === 'half' ? 'Full' : 'Half'}
              </button>
            )}
            {props.onSize && (
              <button type="button" onClick={props.onSize}>
                {props.sizeLabel}
              </button>
            )}
            {props.onChoose && (
              <button type="button" onClick={props.onChoose}>
                Choose
              </button>
            )}
          </div>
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
  shortcuts: { icon: 'bolt', blurb: 'Icon buttons for quick jumps' },
};

function AddToToday({ layout, allowed, onAdd, onClose }: { layout: TodaySlot[]; allowed: (id: TodayModule) => boolean; onAdd: (id: TodayModule) => void; onClose: () => void }) {
  const feats = useFeatures();
  const off = layout.filter((m) => !m.on && allowed(m.id));
  const sleeping = FEATURES.filter((f) => !feats.on(f.id));
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="tile-sheet-back" onClick={onClose}>
      <div className="tile-sheet" role="dialog" aria-label="Add to Today" onClick={(e) => e.stopPropagation()}>
        <div className="tile-sheet-head">
          <h2 className="h2">Add to Today</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        {off.length ? (
          <ul className="rows">
            {off.map((m) => (
              <li key={m.id} className="row">
                <Icon name={TILE_INFO[m.id].icon} size={18} />
                <span className="person-main">
                  <span className="row-title">{TODAY_MODULES[m.id]}</span>
                  <span className="small muted">{TILE_INFO[m.id].blurb}</span>
                </span>
                <button type="button" className="btn sm" onClick={() => onAdd(m.id)}>
                  Add
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Everything’s already on Today.</p>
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

/** Pick the four shortcuts, in the order you tap them. */
function ChooseShortcuts({ onClose }: { onClose: () => void }) {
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
    const next = shown.includes(k) ? shown.filter((x) => x !== k) : shown.length < 4 ? [...shown, k] : shown;
    setPicked(next);
    void act({ path: '/api/settings', method: 'PATCH', body: { shortcuts: next } });
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="tile-sheet-back" onClick={onClose}>
      <div className="tile-sheet" role="dialog" aria-label="Choose shortcuts" onClick={(e) => e.stopPropagation()}>
        <div className="tile-sheet-head">
          <h2 className="h2">Shortcuts</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <p className="small muted">{shown.length < 4 ? 'Pick up to four. They show in the order you pick them.' : 'That’s four. Tap one to take it off, then pick another.'}</p>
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
      <NoteEditor
        value={body}
        onSave={(b) => act({ path: `/api/daily/${date}`, method: 'PUT', body: { body: b } })}
        foldKey={`daily:${date}`}
        placeholder="Write about the day"
        minHeight={110}
      />
    </section>
  );
}


