import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../../api';
import { useAreas } from '../../areas';
import { Icon } from '../../components/Icon';
import { type MapColors, MapEngine, type MapKind, type MapLinkIn, type MapNodeIn } from './engine';
import './map.css';

/*
 * The connection map: notes, people, tasks, and events, linked by @mentions, the people at a meeting or event,
 * and the task a note belongs to. On the Notes page it's the Map view; on a note's own page, a small map of just
 * that note's connections.
 */

type Graph = { nodes: MapNodeIn[]; links: MapLinkIn[] };

const KINDS: { kind: MapKind; label: string; one: string }[] = [
  { kind: 'note', label: 'Notes', one: 'Note' },
  { kind: 'person', label: 'People', one: 'Person' },
  { kind: 'task', label: 'Tasks', one: 'Task' },
  { kind: 'event', label: 'Events', one: 'Event' },
  { kind: 'daily', label: 'Daily notes', one: 'Daily note' },
];
const kindName = (k: MapKind) => KINDS.find((x) => x.kind === k)?.one ?? 'Item';

const HIDDEN_KEY = 'pos-map-hidden';
const UNLINKED_KEY = 'pos-map-unlinked';
const load = <T,>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const save = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {}
};

export function pathFor(n: MapNodeIn) {
  if (n.type === 'daily') return n.date ? `/daily/${n.date}` : '/notes?kind=daily';
  if (n.type === 'note') return `/notes/${n.id}`;
  if (n.type === 'person') return `/people/${n.id}`;
  if (n.type === 'task') return `/t/${n.id}`;
  return `/e/${n.id}`;
}

/** Canvas can't read CSS variables, so resolve the theme's colors (and each area's) to plain values. */
function useMapColors(): MapColors {
  const areas = useAreas();
  const [theme, setTheme] = useState(0);
  useEffect(() => {
    // Light, dark, or a new preset: read the colors again.
    const mo = new MutationObserver(() => setTheme((n) => n + 1));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style', 'class', 'data-preset'] });
    const head = document.getElementById('dmb-preset');
    if (head) mo.observe(head, { childList: true, characterData: true, subtree: true });
    return () => mo.disconnect();
  }, []);
  return useMemo(() => {
    const css = getComputedStyle(document.documentElement);
    const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    const muted = v('--text-3', '#85858b');
    return {
      text: v('--text', '#1c1c1e'),
      muted,
      line: v('--line-2', '#d8d5ce'),
      surface: v('--surface', '#ffffff'),
      area: (id) => {
        const c = id ? areas.get(id)?.color : undefined;
        return c && !c.startsWith('var(') ? c : muted;
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas.areas, theme]);
}

type CanvasProps = {
  graph: Graph;
  colors: MapColors;
  selected?: string | null;
  focus?: string;
  compact?: boolean;
  height: number;
  onTap: (id: string | null) => void;
  engineRef?: React.MutableRefObject<MapEngine | null>;
  /** Bump to center the view on the selection (after a search). */
  centerOn?: number;
};

function MapCanvas({ graph, colors, selected = null, focus, compact, height, onTap, engineRef, centerOn }: CanvasProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<MapEngine | null>(null);
  const tap = useRef(onTap);
  tap.current = onTap;

  useLayoutEffect(() => {
    const e = new MapEngine(canvas.current!, colors, { compact, onTap: (id) => tap.current(id) });
    engine.current = e;
    if (engineRef) engineRef.current = e;
    const ro = new ResizeObserver(([entry]) => e.resize(entry.contentRect.width, entry.contentRect.height));
    ro.observe(wrap.current!);
    return () => {
      ro.disconnect();
      e.destroy();
      engine.current = null;
      if (engineRef) engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => engine.current?.setData(graph.nodes, graph.links, focus), [graph, focus]);
  useEffect(() => engine.current?.setColors(colors), [colors]);
  useEffect(() => engine.current?.select(selected, false), [selected]);
  useEffect(() => {
    if (centerOn) engine.current?.select(selected, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centerOn]);

  return (
    <div ref={wrap} className={`map-canvas${compact ? ' compact' : ''}`} style={{ height }}>
      <canvas ref={canvas} aria-hidden="true" />
    </div>
  );
}

/** For screen readers: every dot and what it connects to. */
function MapList({ graph }: { graph: Graph }) {
  const names = new Map(graph.nodes.map((n) => [n.id, n.label]));
  const near = new Map<string, string[]>();
  for (const l of graph.links) {
    near.set(l.source, [...(near.get(l.source) ?? []), names.get(l.target) ?? '']);
    near.set(l.target, [...(near.get(l.target) ?? []), names.get(l.source) ?? '']);
  }
  return (
    <ul className="sr-only" aria-label="Everything on the map">
      {graph.nodes.slice(0, 500).map((n) => (
        <li key={n.id}>
          {kindName(n.type)}: {n.label}. {near.get(n.id)?.length ? `Connected to ${near.get(n.id)!.join(', ')}.` : 'No connections.'}
        </li>
      ))}
    </ul>
  );
}

/** How tall the map can be: down to the tab bar on a phone, a big panel on a computer. */
function useFillHeight(ref: React.RefObject<HTMLElement | null>, min = 320) {
  const [h, setH] = useState(480);
  useLayoutEffect(() => {
    const measure = () => {
      const top = ref.current?.getBoundingClientRect().top ?? 0;
      const bar = document.querySelector<HTMLElement>('.tabbar');
      const barH = bar && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect().height : 0;
      const room = window.innerHeight - Math.max(0, top) - barH - 16;
      setH(Math.max(min, Math.min(window.innerWidth >= 900 ? 760 : 2000, Math.round(room))));
    };
    measure();
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, [ref, min]);
  return h;
}

/** The Map view on the Notes page. */
export function NotesMap() {
  const nav = useNavigate();
  const colors = useMapColors();
  const [hidden, setHidden] = useState<MapKind[]>(() => load(HIDDEN_KEY, []));
  const [unlinked, setUnlinked] = useState<boolean>(() => load(UNLINKED_KEY, false));
  const { data, isLoading } = useApi<Graph>(`/api/graph${unlinked ? '?unlinked=1' : ''}`, ['/api/graph', unlinked]);
  const [sel, setSel] = useState<string | null>(null);
  const [center, setCenter] = useState(0);
  const [q, setQ] = useState('');
  const [miss, setMiss] = useState(false);
  const engine = useRef<MapEngine | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const height = useFillHeight(area);

  const graph = useMemo<Graph>(() => {
    if (!data) return { nodes: [], links: [] };
    const off = new Set(hidden);
    const shown = new Set(data.nodes.filter((n) => !off.has(n.type)).map((n) => n.id));
    const links = data.links.filter((l) => shown.has(l.source) && shown.has(l.target));
    const used = new Set(links.flatMap((l) => [l.source, l.target]));
    // Hiding a kind can leave a dot with nothing to connect to: it leaves too, unless lone notes are wanted.
    const nodes = data.nodes.filter((n) => shown.has(n.id) && (used.has(n.id) || (unlinked && n.type === 'note')));
    return { nodes, links };
  }, [data, hidden, unlinked]);

  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  useEffect(() => {
    if (sel && !byId.has(sel)) setSel(null);
  }, [byId, sel]);
  const current = sel ? byId.get(sel) : undefined;
  const count = current ? graph.links.filter((l) => l.source === current.id || l.target === current.id).length : 0;

  const toggle = (k: MapKind) => {
    const next = hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k];
    setHidden(next);
    save(HIDDEN_KEY, next);
  };
  const find = (e: React.FormEvent) => {
    e.preventDefault();
    const t = q.trim().toLowerCase();
    if (!t) return;
    const hit = graph.nodes.find((n) => n.label.toLowerCase().startsWith(t)) ?? graph.nodes.find((n) => n.label.toLowerCase().includes(t));
    setMiss(!hit);
    if (hit) {
      setSel(hit.id);
      setCenter((n) => n + 1);
    }
  };

  return (
    <div className="notes-map">
      <div className="map-filters" role="group" aria-label="Show on the map">
        {KINDS.map((k) => {
          const on = !hidden.includes(k.kind);
          return (
            <button key={k.kind} type="button" className={`map-chip${on ? '' : ' off'}`} aria-pressed={on} onClick={() => toggle(k.kind)}>
              <i className={`map-key k-${k.kind}`} aria-hidden="true" /> {k.label}
            </button>
          );
        })}
        <button
          type="button"
          className={`map-chip${unlinked ? '' : ' off'}`}
          aria-pressed={unlinked}
          onClick={() => {
            setUnlinked(!unlinked);
            save(UNLINKED_KEY, !unlinked);
          }}
        >
          Show unlinked
        </button>
      </div>
      <form className="map-search" onSubmit={find} role="search">
        <Icon name="search" size={15} />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setMiss(false);
          }}
          placeholder="Search the map"
          aria-label="Search the map"
          enterKeyHint="search"
        />
        {miss && <span className="small faint">Not on the map</span>}
      </form>
      <div ref={area} className="map-stage">
        {data && !graph.nodes.length ? (
          <div className="map-empty" style={{ height }}>
            <p className="h3">Nothing connected yet</p>
            <p className="muted small">Mention people, tasks, events, or other notes with @ in a note, and they'll show up here, linked.</p>
          </div>
        ) : (
          <MapCanvas
            graph={graph}
            colors={colors}
            selected={sel}
            height={height}
            engineRef={engine}
            centerOn={center}
            onTap={(id) => {
              if (!id) return setSel(null);
              if (id === sel) {
                const n = byId.get(id);
                if (n) nav(pathFor(n));
                return;
              }
              setSel(id);
            }}
          />
        )}
        {isLoading && !data && <div className="map-loading small faint">Drawing your map…</div>}
        <button type="button" className="map-recenter" onClick={() => engine.current?.recenter()} aria-label="Recenter" title="Recenter">
          <Icon name="target" size={16} />
        </button>
        {current && (
          <div className="map-info" role="status">
            <span className="map-info-text">
              <b>{current.label}</b>
              <span className="faint">
                {' '}
                · {kindName(current.type)} · {count} connection{count === 1 ? '' : 's'}
              </span>
            </span>
            <button type="button" className="btn sm" onClick={() => nav(pathFor(current))}>
              Open
            </button>
            <button type="button" className="icon-btn" aria-label="Clear selection" onClick={() => setSel(null)}>
              <Icon name="x" size={14} />
            </button>
          </div>
        )}
      </div>
      <MapList graph={graph} />
    </div>
  );
}

/** On a note's page: a small map of just that note and what it connects to. Nothing shows if it has none. */
export function NoteConnections({ id }: { id: string }) {
  const nav = useNavigate();
  const colors = useMapColors();
  const { data } = useApi<Graph>('/api/graph', ['/api/graph', false]);
  const graph = useMemo<Graph | null>(() => {
    if (!data) return null;
    const near = new Set<string>([id]);
    for (const l of data.links) {
      if (l.source === id) near.add(l.target);
      if (l.target === id) near.add(l.source);
    }
    if (near.size < 2) return null;
    return {
      nodes: data.nodes.filter((n) => near.has(n.id)),
      links: data.links.filter((l) => near.has(l.source) && near.has(l.target)),
    };
  }, [data, id]);
  if (!graph) return null;
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  return (
    <section className="section note-connections">
      <h2 className="eyebrow">Connections</h2>
      <MapCanvas
        graph={graph}
        colors={colors}
        focus={id}
        compact
        height={200}
        onTap={(tapped) => {
          const n = tapped && tapped !== id ? byId.get(tapped) : undefined;
          if (n) nav(pathFor(n));
        }}
      />
      <MapList graph={graph} />
    </section>
  );
}
