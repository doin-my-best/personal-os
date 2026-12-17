import { startRegistration } from '@simplewebauthn/browser';
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type Prefs, setPref, usePrefs } from '../lib/prefs';
import { DoinMorePage } from './DoinMore';
import { chime, tick } from '../lib/sound';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { foldFrom, foldInto, foldPending, tileOpen, zoomInto, zoomNavigate, zoomOutFrom, zoomOutInto, zoomOutPending, zoomPending, whenPopped } from '../lib/grow';
import { type SettingDoc, slug } from '../lib/settingsSearch';
import { OPTION_WORDS } from '../lib/settingsWords';
import { openSetting, useSettingsSearch } from '../lib/useSettingsSearch';
import { BASE, addDays, api, clearOutbox, parseDate, today, useAct, useApi } from '../api';
import { HELLO_LINK } from './About';
import { SortableList } from '../components/SortableList';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { NoteEditor } from '../components/NoteEditor';
import { DEFAULT_DAY, DaySpanSection } from '../features/dayspan/DaySpan';
import { BODY_FONTS, FONTS, MODULE_SIZES, type ModuleSize, SIZED_MODULES, type Settings, TODAY_MODULES, TODAY_WIDGETS, type TodaySlot, todayLayout, useSettings } from '../settings';
import { useMedia, useUI } from '../ui';
import type { IconName } from '../components/Icon';
import { type Place, searchPlaces } from '../lib/weather';
import '../features/weather/weather.css';
import { AreasSection, PeopleSettingsSection } from './SettingsAreas';
import { HobbyListsSection } from './SettingsHobbies';
import { HabitsSection } from '../features/habits/HabitSettings';
import { RecapSettingsSection, useRecapSettings } from '../features/recap';
import { playIntro } from '../features/intro/Intro';
import { FontPicker } from './FontPicker';
import { TimelinePicker } from '../features/timeline/TimelinePicker';
import { FIGURES } from '../features/looks/figures';
import { AppIconSection, DOTS, DotsSection, FINISHES, FinishSection, RECAPS, RecapLookSection, ThemesSection } from '../features/looks/LooksSections';
import { presetById } from '../features/looks/themes';
import { styleById } from '../features/timeline/registry';
import { StartFresh } from './StartFresh';
import { LockBadge } from '../features/collection/LockBadge';
import { useLockHint } from '../features/collection/useUnlocked';
import { clearCache } from '../lib/cache';
import { AccountSection } from './Account';
import { FEATURES, type FeatureId, featureById, useFeatures } from '../features/registry';
import { FeaturePage, FeaturesIndex } from './Features';
import { useUnread } from '../features/messages';
import { setDevMode, useDevMode } from '../features/collection/useUnlocked';
import { useSupporter } from '../lib/supporter';
import { TabsSection } from './SettingsTabs';
import { TasksSection } from './SettingsTasks';
import { playOnboarding } from '../features/onboarding/Onboarding';

/** Teal, blue, and ink are yours from the start; the rest unlock in your Collection. */
export const ACCENTS = ['#1F6F68', '#3E5FCB', '#1C1C1E', '#B4532A', '#7A4FB5', '#2F7D32', '#B8336A', '#C08A1E'];

/** Settings is a short menu; each item is its own page (side by side on a wide screen). */
/** Sections that belong to a feature go away with it. */
const SECTION_FEATURE: Record<string, FeatureId> = { weather: 'weather', people: 'people', recap: 'recap', habits: 'habits', lists: 'hobbies' };

const SECTIONS: { id: string; label: string; icon: IconName; hint: string }[] = [
  { id: 'appearance', label: 'Appearance', icon: 'palette', hint: 'Themes, colors, fonts, the timeline, and more' },
  { id: 'today', label: 'Today', icon: 'today', hint: 'Sections, sizes, and the daily note template' },
  { id: 'dates', label: 'Date & Time', icon: 'clock', hint: 'Time zone, date format, and 12 or 24 hour' },
  { id: 'tasks', label: 'Tasks', icon: 'tasks', hint: 'Start dates, sub-tasks, statuses, and where new tasks land' },
  { id: 'weather', label: 'Weather', icon: 'cloudSun', hint: 'Your town, units, and how much to show' },
  { id: 'areas', label: 'Areas', icon: 'folder', hint: 'Colored labels for tasks and notes, up to 10' },
  { id: 'people', label: 'People', icon: 'people', hint: 'Which details to keep for each area' },
  { id: 'recap', label: 'Recap', icon: 'sparkle', hint: 'When your week in review shows up' },
  { id: 'calendars', label: 'Calendars', icon: 'calendar', hint: 'Optional: connect Google or iCloud' },
  { id: 'habits', label: 'Habits', icon: 'flame', hint: 'What you track, which days, and your streaks' },
  { id: 'lists', label: 'Hobbies', icon: 'hobbies', hint: 'Your hobby lists' },
  { id: 'backup', label: 'GitHub backup', icon: 'backup', hint: 'Markdown copy to GitHub' },
  { id: 'shortcut', label: 'iPhone Shortcut', icon: 'phone', hint: 'Capture from anywhere' },
  { id: 'signin', label: 'Account', icon: 'lock', hint: 'Email and passkeys' },
  { id: 'fresh', label: 'Start fresh', icon: 'sync', hint: 'Clear everything and begin again' },
  { id: 'accessibility', label: 'Accessibility', icon: 'user', hint: 'Motion, text size, and contrast' },
  { id: 'language', label: 'Language and region', icon: 'globe', hint: 'Language, week start, and formats' },
  { id: 'sound', label: 'Sound and haptics', icon: 'headphones', hint: 'Small sounds and taps' },
  { id: 'tabs', label: 'Phone tab bar', icon: 'phone', hint: 'The bar along the bottom on phones' },
  { id: 'notifications', label: 'Notifications', icon: 'bell', hint: 'Reminders and nudges' },
  { id: 'defaults', label: 'Defaults', icon: 'flag', hint: 'Where the app opens' },
  { id: 'devices', label: 'Devices', icon: 'laptop', hint: 'Where you’re signed in, and signing out' },
];

/** Appearance is a short menu; each look has its own page. */
const LOOKS: { id: string; label: string; icon: IconName }[] = [
  { id: 'theme', label: 'Theme and colors', icon: 'palette' },
  { id: 'fonts', label: 'Fonts', icon: 'pen' },
  { id: 'line', label: 'Day line', icon: 'sparkle' },
  { id: 'finish', label: 'Finish moment', icon: 'check' },
  { id: 'recap', label: 'Recap look', icon: 'star' },
  { id: 'intro', label: 'Opening animation', icon: 'rocket' },
  { id: 'icon', label: 'App icon', icon: 'phone' },
];

/** Old links (and the Collection) point at /settings/appearance#section; each now has its own page. */
const HASH_TO_LOOK: Record<string, string> = {
  themes: 'theme',
  colors: 'theme',
  fonts: 'fonts',
  timeline: 'line',
  dots: 'line',
  finish: 'finish',
  recap: 'recap',
  icons: 'icon',
};

/**
 * Settings is three steps deep, all tiles until the last:
 *   1. the groups (Day, Appearance, and so on),
 *   2. a group's items,
 *   3. the settings page itself.
 * Each group has its own color and icon, which carry down through its items and pages, so you always know
 * where you are. Tapping a tile grows it into the next step; going back shrinks it home.
 */
type Entry = {
  id: string;
  label: string;
  icon: IconName;
  to?: string;
  onClick?: () => void;
  feature?: FeatureId;
  /** Only the owner sees it (it needs secrets set on the server). */
  owner?: boolean;
};
type Group = { id: string; label: string; icon: IconName; color: string; blurb: string; items: Entry[] };

const GROUPS: Group[] = [
  {
    id: 'looks',
    label: 'Appearance',
    icon: 'palette',
    color: '#7A4FB5',
    blurb: 'Theme, fonts, and the day line',
    items: [
      { id: 'theme', label: 'Theme and colors', icon: 'palette', to: '/settings/appearance/theme' },
      { id: 'fonts', label: 'Fonts', icon: 'pen', to: '/settings/appearance/fonts' },
      { id: 'line', label: 'Day line', icon: 'sparkle', to: '/settings/appearance/line' },
      { id: 'finish', label: 'Finish moment', icon: 'check', to: '/settings/appearance/finish' },
      { id: 'recaplook', label: 'Recap look', icon: 'star', to: '/settings/appearance/recap' },
      { id: 'intro', label: 'Opening animation', icon: 'rocket', to: '/settings/appearance/intro' },
      { id: 'icon', label: 'App icon', icon: 'phone', to: '/settings/appearance/icon' },
    ],
  },
  {
    id: 'access',
    label: 'Experience',
    icon: 'user',
    color: '#B0457A',
    blurb: 'Accessibility, language, dates, sound, and tabs',
    items: [
      { id: 'accessibility', label: 'Accessibility', icon: 'user', to: '/settings/accessibility' },
      { id: 'language', label: 'Language and region', icon: 'globe', to: '/settings/language' },
      { id: 'dates', label: 'Date & Time', icon: 'clock', to: '/settings/dates' },
      { id: 'sound', label: 'Sound and haptics', icon: 'headphones', to: '/settings/sound' },
      { id: 'tabs', label: 'Phone tab bar', icon: 'phone', to: '/settings/tabs' },
    ],
  },
  {
    // Every optional part of the app gets its own tile: what it is, and a switch to turn it on or off.
    id: 'features',
    label: 'Features',
    icon: 'box',
    color: '#2C8C99',
    blurb: 'Turn on the extras you want',
    items: [
      ...FEATURES.map((f) => ({ id: `feature-${f.id}`, label: f.name, icon: f.icon as IconName, to: `/settings/features/${f.id}?from=features` })),
    ],
  },
  {
    id: 'help',
    label: 'Care',
    icon: 'heart',
    color: '#2F7D32',
    blurb: 'Messages, the tour, and saying hello',
    items: [
      { id: 'messages', label: 'Messages', icon: 'inbox', to: '/messages' },
      { id: 'tour', label: 'Intro tour', icon: 'guide', onClick: playOnboarding },
      { id: 'about', label: 'About', icon: 'info', to: '/about' },
      { id: 'message', label: 'Send a message', icon: 'chat', onClick: () => (location.href = HELLO_LINK) },
    ],
  },
  {
    id: 'day',
    label: 'Day',
    icon: 'today',
    color: '#C08A1E',
    blurb: 'Today, notifications, habits, and your week',
    items: [
      { id: 'today', label: 'Today', icon: 'today', to: '/settings/today' },
      { id: 'notifications', label: 'Notifications', icon: 'bell', to: '/settings/notifications' },
      { id: 'habits', label: 'Habits', icon: 'flame', to: '/settings/habits', feature: 'habits' },
      { id: 'recap', label: 'Recap', icon: 'sparkle', to: '/settings/recap', feature: 'recap' },
    ],
  },
  {
    id: 'stuff',
    label: 'Organize',
    icon: 'folder',
    color: '#1F6F68',
    blurb: 'Areas, tasks, hobbies, and defaults',
    items: [
      { id: 'areas', label: 'Areas', icon: 'folder', to: '/settings/areas' },
      { id: 'tasks', label: 'Tasks', icon: 'tasks', to: '/settings/tasks' },
      { id: 'lists', label: 'Hobbies', icon: 'hobbies', to: '/settings/lists', feature: 'hobbies' },
      { id: 'people', label: 'People', icon: 'people', to: '/settings/people', feature: 'people' },
      { id: 'defaults', label: 'Defaults', icon: 'flag', to: '/settings/defaults' },
    ],
  },
  {
    id: 'connect',
    label: 'Connect',
    icon: 'calendar',
    color: '#3E5FCB',
    blurb: 'Calendars, weather, and Shortcuts',
    items: [
      { id: 'calendars', label: 'Calendars', icon: 'calendar', to: '/settings/calendars' },
      { id: 'weather', label: 'Weather', icon: 'cloudSun', to: '/settings/weather', feature: 'weather' },
      { id: 'shortcut', label: 'iPhone Shortcut', icon: 'phone', to: '/settings/shortcut' },
      { id: 'backup', label: 'GitHub backup', icon: 'backup', to: '/settings/backup', owner: true },
    ],
  },
  {
    id: 'data',
    label: 'Data',
    icon: 'lock',
    color: '#B4532A',
    blurb: 'Export, account, devices, and the fine print',
    items: [
      { id: 'export', label: 'Export', icon: 'download', to: '/export' },
      { id: 'signin', label: 'Account', icon: 'lock', to: '/settings/signin' },
      { id: 'devices', label: 'Devices', icon: 'laptop', to: '/settings/devices' },
      { id: 'fresh', label: 'Start fresh', icon: 'sync', to: '/settings/fresh' },
      { id: 'privacy-policy', label: 'Privacy Policy', icon: 'shield', onClick: () => window.open('/privacy', '_blank', 'noopener') },
      { id: 'terms', label: 'Terms', icon: 'info', onClick: () => window.open('/terms', '_blank', 'noopener') },
    ],
  },
];

/** The group a settings page lives in, from its address. */
function groupOf(path: string, from: string | null): Group | undefined {
  if (from) return GROUPS.find((g) => g.id === from);
  const clean = path.split('?')[0];
  return GROUPS.find((g) => g.items.some((x) => x.to?.split('?')[0] === clean)) ?? (clean.startsWith('/settings/appearance/') ? GROUPS.find((g) => g.id === 'looks') : undefined);
}

export function SettingsPage() {
  const { section, sub: rawSub } = useParams();
  const { hash, pathname, search } = useLocation();
  const from = new URLSearchParams(search).get('from');
  const here = pathname.replace(/^.*?(\/settings)/, '$1');
  const group = GROUPS.find((g) => g.id === section);
  const current = SECTIONS.find((x) => x.id === section)?.id ?? null;
  const sub = current === 'appearance' ? LOOKS.find((x) => x.id === rawSub)?.id : undefined;
  // /settings/appearance#dots and friends go to the page that now holds that look, keeping the hash for the flash.
  if (current === 'appearance' && !sub && hash && HASH_TO_LOOK[hash.slice(1)]) {
    return <Navigate to={`/settings/appearance/${HASH_TO_LOOK[hash.slice(1)]}${hash}`} replace />;
  }
  // Appearance's own menu is now the Appearance group's tiles.
  if (current === 'appearance' && !sub) return <Navigate to="/settings/looks" replace />;

  if (!section) return <SettingsHome />;
  if (section === 'more') return <DoinMorePage />;
  if (group && !rawSub) return <GroupPage group={group} />;

  // Step 3: a settings page, wearing its group's color, with the way back to that group.
  const home = section === 'features' ? GROUPS.find((g) => g.id === (from ?? 'features')) : groupOf(here, from);
  const tint = (home ?? GROUPS.find((g) => g.id === 'stuff'))!;
  const back = home ? { to: `/settings/${home.id}`, label: home.label } : { to: '/settings', label: 'Settings' };
  // Start dates moved from Features to Settings › Organize › Tasks.
  if (section === 'features' && rawSub === 'startdates') return <Navigate to="/settings/tasks" replace />;
  if (section === 'features') {
    const f = rawSub ? featureById(rawSub) : undefined;
    return (
      <div className="page narrow settings-tier" style={{ '--group': tint.color } as CSSProperties}>
        {f ? (
          <PageHeader back={back} title={<TierTitle icon={f.icon as IconName} label={f.name} />} />
        ) : (
          <PageHeader back={back} title={<TierTitle icon="box" label="All features" />} />
        )}
        {f ? <FeaturePage id={rawSub!} /> : <FeaturesIndex />}
        <FoldBack to={back.to} />
      </div>
    );
  }
  if (!current) return <Navigate to="/settings" replace />;
  const meta = SECTIONS.find((x) => x.id === current)!;
  const look = sub ? LOOKS.find((x) => x.id === sub)! : null;
  return (
    <div className="page narrow settings-tier" style={{ '--group': tint.color } as CSSProperties}>
      <PageHeader back={back} title={<TierTitle icon={look?.icon ?? meta.icon} label={look?.label ?? meta.label} />} />
      <SettingsSection id={current} sub={sub} />
      <FoldBack to={back.to} />
    </div>
  );
}

/** On a settings page: heading back to its group (the back link or the browser's back), the page folds into its tile. */
function FoldBack({ to }: { to: string }) {
  useEffect(() => {
    const self = location.pathname + location.search;
    const isGroup = (path: string) => path.replace(/\/$/, '').endsWith(to);
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.<HTMLAnchorElement>('a[href]');
      if (a && !a.target && isGroup(new URL(a.href).pathname)) foldFrom(self);
    };
    const stop = whenPopped(() => isGroup(location.pathname) && foldFrom(self));
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      stop();
    };
  }, [to]);
  return null;
}

/** A settings page's title: the item's icon in its group's color, then its name. */
function TierTitle({ icon, label }: { icon: IconName; label: string }) {
  return (
    <h1 className="title tier-title">
      <span className="tier-badge" aria-hidden="true">
        <Icon name={icon} size={20} />
      </span>
      {label}
    </h1>
  );
}

/** Step 1: the groups. */
function SettingsHome() {
  const { on } = useFeatures();
  const navigate = useNavigate();
  const dev = useDevMode();
  const { data: settings } = useSettings();
  const [find, setFind] = useState('');
  // A group's page lays its tiles out at 150px or wider, 10px apart, across this same width; the maps match it.
  const homeGrid = useRef<HTMLUListElement>(null);
  const [cols, setCols] = useState(2);
  useLayoutEffect(() => {
    const el = homeGrid.current;
    if (!el) return;
    // Asks the browser: a hidden copy of a group page's grid, at this width, says how many columns it gets.
    const fit = () => {
      const probe = el.parentElement?.querySelector<HTMLElement>('.set-grid-probe');
      const n = probe ? getComputedStyle(probe).gridTemplateColumns.split(' ').filter(Boolean).length : 2;
      setCols(Math.max(1, n));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Back from a group page: its tiles shrink into that group's little map.
  useLayoutEffect(() => {
    const el = homeGrid.current;
    const g = GROUPS.find((x) => zoomOutPending(x.id));
    if (!el || !g) return;
    const minis = [...el.querySelectorAll<HTMLElement>(`a[href$="/settings/${g.id}"] .set-mini i`)];
    const page = el.closest<HTMLElement>('.settings-tier');
    const around = [...(page?.querySelectorAll<HTMLElement>('.more-tile, .set-grid.groups > li > a, .dev-toggle') ?? [])].filter(
      (t) => !t.getAttribute('href')?.endsWith(`/settings/${g.id}`),
    );
    const frame = requestAnimationFrame(() => zoomOutInto(g.id, minis, around));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="page narrow settings-tier">
      <PageHeader title="Settings" />
      {/* Doin' More leads, full width, above the groups. */}
      <MoreTile />
      <SettingsFind q={find} setQ={setFind} />
      {/* The groups as small tiles, so all of them fit on one phone screen. Each carries a little map of the page
          it opens, laid out with the same number of columns that page will have on this screen. */}
      <ul className="set-grid set-grid-probe" aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} />
        ))}
      </ul>
      <ul className="set-grid groups compact" ref={homeGrid} hidden={!!find.trim()}>
        {GROUPS.map((g) => {
          const items = g.items.filter((x) => (!x.feature || on(x.feature)) && (!x.owner || settings?.isOwner));
          return (
            <li key={g.id}>
              <Link
                to={`/settings/${g.id}`}
                className="set-tile group-tile"
                style={{ '--group': g.color } as CSSProperties}
                title={g.blurb}
                onClick={(e) => {
                  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  e.preventDefault();
                  const minis = [...e.currentTarget.querySelectorAll<HTMLElement>('.set-mini i')];
                  zoomNavigate(g.id, minis, () => navigate(`/settings/${g.id}`), `/settings|${e.currentTarget.getAttribute('href')}`);
                }}
              >
                <span className="set-ic">
                  <Icon name={g.icon} size={19} />
                </span>
                <span className="set-name">{g.label}</span>
                <span className="set-mini" aria-label={`${items.length} settings`} style={{ gridTemplateColumns: `repeat(${Math.min(cols, items.length)}, 7px)` }}>
                  {items.map((x) => (
                    <i key={x.id} />
                  ))}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {/* For the owner's testing only: everything unlocked on this device. Nobody else sees it. */}
      {settings?.isOwner && (
      <label className="dev-toggle">
        <input type="checkbox" checked={dev} onChange={(e) => setDevMode(e.target.checked)} />
        <span>
          <b>Dev mode</b> <span className="muted">Unlock everything on this device, for testing</span>
        </span>
      </label>
      )}
    </div>
  );
}

function MoreTile() {
  const { data } = useApi<{ tier: string; active: boolean; daysLeft: number | null }>('/api/plan', ['plan']);
  const line = !data
    ? ''
    : data.tier === 'trial'
      ? data.daysLeft !== null && data.daysLeft <= 3
        ? `Your free trial ends in ${data.daysLeft} ${data.daysLeft === 1 ? 'day' : 'days'}. Nothing you made goes anywhere.`
        : `Your free trial · ${data.daysLeft} ${data.daysLeft === 1 ? 'day' : 'days'} left`
      : data.active
        ? 'Thank you for keeping it going'
        : 'Make it yours, reminders, and more · 14 days free';
  return (
    <Link to="/settings/more" className="set-tile more-tile" data-grow style={{ '--group': '#2F7D32' } as CSSProperties}>
      <span className="set-ic">
        <Icon name="heart" size={22} />
      </span>
      <span className="more-tile-text">
        <span className="set-name">Doin’ More</span>
        <span className="set-hint">{line}</span>
      </span>
      <Icon name="chevron" size={16} className="faint" />
    </Link>
  );
}

/** Step 2: one group's items, each a tile with a peek at what it's set to. */
function GroupPage({ group }: { group: Group }) {
  const { on } = useFeatures();
  const { data } = useApi<Settings>('/api/settings');
  const unread = useUnread();
  const items = group.items.filter((x) => (!x.feature || on(x.feature)) && (!x.owner || data?.isOwner));
  const navigate = useNavigate();
  // Arriving from the group's little map: the tiles zoom out of it.
  const grid = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    if (!zoomPending(group.id) || !grid.current) return;
    const tiles = [...grid.current.querySelectorAll<HTMLElement>(':scope > li > .set-tile')];
    for (const t of tiles) t.style.opacity = '0';
    const frame = requestAnimationFrame(() => zoomInto(group.id, tiles));
    return () => cancelAnimationFrame(frame);
  }, [group.id]);
  // Back from one of its pages: that page folds into its tile.
  useLayoutEffect(() => {
    const key = foldPending();
    if (!key || !grid.current) return;
    const tiles = [...grid.current.querySelectorAll<HTMLElement>(':scope > li > .set-tile')];
    const tile = tiles.find((t) => t.getAttribute('href') === key) ?? null;
    if (tile) tile.style.opacity = '0';
    const frame = requestAnimationFrame(() => foldInto(tile, tiles.filter((t) => t !== tile)));
    return () => cancelAnimationFrame(frame);
  }, [group.id]);
  // Heading back to Settings (the back link, the sidebar, or the browser's back): the tiles fold back into the map.
  useEffect(() => {
    const tiles = () => [...(grid.current?.querySelectorAll<HTMLElement>(':scope > li > .set-tile') ?? [])];
    const isHome = (path: string) => /\/settings\/?$/.test(path);
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.<HTMLAnchorElement>('a[href]');
      if (a && !a.target && isHome(new URL(a.href).pathname)) zoomOutFrom(group.id, tiles());
    };
    const stop = whenPopped(() => isHome(location.pathname) && zoomOutFrom(group.id, tiles()));
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      stop();
    };
  }, [group.id]);
  const hints: Record<string, string | undefined> = {
    ...(data ? lookHints(data) : {}),
    ...Object.fromEntries(FEATURES.map((f) => [`feature-${f.id}`, on(f.id) ? 'On' : 'Off'])),
    messages: unread ? `${unread} new` : undefined,
    tabs: 'Phones only',
    dates: data ? DATE_HINT[data.dateFormat ?? 'short'] : undefined,
  };
  return (
    <div className="page narrow settings-tier" style={{ '--group': group.color } as CSSProperties}>
      <PageHeader back={{ to: '/settings', label: 'Settings' }} title={<TierTitle icon={group.icon} label={group.label} />} />
      <ul className="set-grid" ref={grid}>
        {items.map((x) => {
          const inner = (
            <>
              <span className="set-ic">
                <Icon name={x.icon} size={20} />
              </span>
              <span className="set-name">{x.label}</span>
              {hints[x.id] && <span className="set-hint">{hints[x.id]}</span>}
              {/* A little list: there are options to work with inside. Pages and actions don't get one. */}
              {x.to?.startsWith('/settings/') && (
                <span className="set-mini list" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              )}
            </>
          );
          return (
            <li key={x.id}>
              {x.to ? (
                x.to.startsWith('/settings/') ? (
                  <Link
                    to={x.to}
                    className="set-tile"
                    onClick={(e) => {
                      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      tileOpen(e.currentTarget, () => navigate(x.to!));
                    }}
                  >
                    {inner}
                  </Link>
                ) : (
                  <Link to={x.to} className="set-tile" data-grow>
                    {inner}
                  </Link>
                )
              ) : (
                <button type="button" className="set-tile" onClick={x.onClick}>
                  {inner}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Today's date in each format, so the tile shows what you'll actually see. */
const DATE_HINT: Record<string, string> = (() => {
  const d = new Date();
  const [y, m, day] = [d.getFullYear(), d.getMonth() + 1, d.getDate()];
  return {
    short: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
    us: `${m}/${day}/${y}`,
    eu: `${day}/${m}/${y}`,
    iso: `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  };
})();

/**
 * Opening a section with a hash (like /settings/appearance#themes, from the Collection) scrolls to that part
 * and gives it a soft flash, so it's easy to spot.
 */
function useJumpToHash(ready: boolean, section: string) {
  const { hash } = useLocation();
  useEffect(() => {
    if (!ready || !hash) return;
    const target = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (!target) return;
    const box = target.matches('.section') ? target : (target.querySelector<HTMLElement>('.section') ?? target);
    const frame = requestAnimationFrame(() => {
      box.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      box.classList.remove('flash');
      void box.offsetWidth;
      box.classList.add('flash');
    });
    const done = window.setTimeout(() => box.classList.remove('flash'), 2400);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(done);
    };
  }, [ready, hash, section]);
}

function SettingsSection({ id, sub }: { id: string; sub?: string }) {
  const { data } = useApi<Settings>('/api/settings');
  useJumpToHash(!!data, `${id}/${sub ?? ''}`);
  const act = useAct();
  const ui = useUI();
  const [syncing, setSyncing] = useState(false);
  const lockHint = useLockHint();
  // The hint for a locked color, after it's tapped.
  const [peek, setPeek] = useState<string | null>(null);
  if (!data) return null;
  const set = (body: Partial<Settings>) => act({ path: '/api/settings', method: 'PATCH', body });
  const endpoint = `${location.origin}${BASE}/api/capture`;

  const show = (x: string) => id === x;

  return (
    <div className="settings-sections">
      {show('tabs') && <TabsSection value={data.tabs} save={set} />}

      {show('appearance') && sub === 'theme' && (
      <>
      <section className="section" id="colors" style={{ gap: 12 }}>
        <h2 className="h2">Accent and mode</h2>
        <div className="swatches" role="radiogroup" aria-label="Accent color">
          {ACCENTS.map((c) => {
            const locked = lockHint(`accent:${c}`);
            return (
              <button
                key={c}
                role="radio"
                aria-checked={data.accent.toLowerCase() === c.toLowerCase()}
                aria-disabled={!!locked}
                aria-label={locked ? `${c}, locked: ${locked}` : c}
                title={locked ?? undefined}
                className={`swatch${data.accent.toLowerCase() === c.toLowerCase() ? ' on' : ''}${locked ? ' locked' : ''}`}
                style={{ background: c }}
                onClick={locked ? () => setPeek(locked) : () => set({ accent: c })}
              >
                {locked && <Icon name="lock" size={12} />}
              </button>
            );
          })}
          {lockHint('accent:custom') ? (
            <button
              type="button"
              className="swatch locked"
              aria-disabled
              aria-label={`Custom color, locked: ${lockHint('accent:custom')}`}
              title={lockHint('accent:custom') ?? undefined}
              style={{ background: 'conic-gradient(#e66, #ec6, #6c6, #6ce, #66e, #c6e, #e66)' }}
              onClick={() => setPeek(lockHint('accent:custom'))}
            >
              <Icon name="lock" size={12} />
            </button>
          ) : (
            <label className="swatch" style={{ background: 'conic-gradient(#e66, #ec6, #6c6, #6ce, #66e, #c6e, #e66)', position: 'relative' }}>
              <span className="sr-only">Custom color</span>
              <input type="color" value={data.accent} onChange={(e) => set({ accent: e.target.value })} style={{ position: 'absolute', inset: 0, opacity: 0 }} />
            </label>
          )}
        </div>
        {peek && <LockBadge hint={peek} />}
        <div className="seg" role="group" aria-label="Theme">
          {(['system', 'light', 'dark'] as const).map((t) => (
            <button key={t} className={data.theme === t ? 'on' : ''} onClick={() => set({ theme: t })}>
              {t === 'system' ? 'Match device' : t === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}
        </div>
      </section>

      <ThemesSection value={data.themePreset ?? 'paper'} save={set} custom={data.customTheme} />
      </>
      )}

      {show('appearance') && sub === 'fonts' && (
      <>
      <section className="section" id="fonts" style={{ gap: 10 }}>
        <FontPicker heading={data.headerFont} body={data.bodyFont ?? 'inter'} onSave={(v) => set(v)} />
      </section>
      </>
      )}

      {show('appearance') && sub === 'line' && (
      <>
      <div id="timeline" className="look-anchor">
        <TimelinePicker value={data.timelineStyle ?? 'comet'} motion={data.timelineMotion ?? 'on'} onSave={(v) => set(v)} />
      </div>

      <DotsSection value={data.dotStyle ?? 'classic'} save={set} />
      </>
      )}

      {show('appearance') && sub === 'finish' && (
      <>
      <FinishSection value={data.finishStyle ?? 'pop'} save={set} />
      </>
      )}

      {show('appearance') && sub === 'recap' && (
      <>
      <RecapLookSection value={data.recapLook ?? 'classic'} save={set} />
      </>
      )}

      {show('appearance') && sub === 'icon' && (
      <>
      <AppIconSection value={data.appIcon ?? 'classic'} save={set} />
      </>
      )}

      {show('appearance') && sub === 'intro' && (
      <>
      <section className="section" id="intro" style={{ gap: 10 }}>
        <h2 className="h2">Opening animation</h2>
        <div className="seg" role="group" aria-label="Opening animation">
          {(
            [
              ['daily', 'Once a day'],
              ['always', 'Every open'],
              ['off', 'Off'],
            ] as const
          ).map(([m, label]) => (
            <button key={m} className={(data.introMode ?? 'daily') === m ? 'on' : ''} onClick={() => set({ introMode: m })}>
              {label}
            </button>
          ))}
        </div>
        <p className="small muted">
          The logo comes to life when you open the app.{' '}
          <button type="button" className="intro-replay" onClick={playIntro}>
            Play it now
          </button>
        </p>
      </section>
      </>
      )}

      {show('today') && (
      <>
      <TodaySection saved={data.todayModules} onSave={(todayModules) => set({ todayModules })} />

      <DaySpanSection start={data.dayStart ?? DEFAULT_DAY.start} end={data.dayEnd ?? DEFAULT_DAY.end} onSave={(v) => set(v)} />

      <section className="section" id="template" style={{ gap: 10 }}>
        <h2 className="h2">Daily note template</h2>
        <div className="editor-box">
          <NoteEditor value={data.dailyTemplate} onSave={(dailyTemplate) => set({ dailyTemplate })} foldKey="template:daily" placeholder="Sections for every day, like Work and Home" minHeight={70} />
        </div>
      </section>

      </>
      )}

      {show('fresh') && <StartFresh />}

      {show('calendars') && <CalendarsSection />}
      {show('dates') && <DatesSection data={data} set={set} />}
      {show('tasks') && <TasksSection data={data} set={set} />}
      {['accessibility', 'language', 'sound', 'defaults', 'privacy'].includes(id) && <PrefsSection id={id} />}
      {show('devices') && <DevicesSection />}
      {show('notifications') && <NotificationsSection />}

      {show('recap') && <RecapSettingsSection />}

      {show('weather') && <WeatherSection data={data} set={set} />}

      {show('areas') && <AreasSection />}

      {show('people') && <PeopleSettingsSection />}

      {show('habits') && <HabitsSection />}

      {show('lists') && <HobbyListsSection />}

      {show('backup') && (
      <section className="section" id="backup" style={{ gap: 10 }}>
        <h2 className="h2">Markdown copy</h2>
        {data.vault.configured ? (
          <>
            <p className="muted">
              Copies to <b>{data.vault.repo}</b>
              {data.vault.lastSync ? ` · last synced ${new Date(data.vault.lastSync).toLocaleString()}` : ' · not synced yet'}
            </p>
            {data.vault.lastError && <p className="error">{data.vault.lastError}</p>}
            <div>
              <button
                className="btn"
                disabled={syncing}
                onClick={async () => {
                  setSyncing(true);
                  try {
                    const r = await api<{ changed: number }>('/api/vault/sync', { method: 'POST' });
                    ui.toast(r.changed ? `Synced ${r.changed} ${r.changed === 1 ? 'file' : 'files'}` : 'Already up to date');
                  } catch (e) {
                    ui.toast((e as Error).message);
                  } finally {
                    setSyncing(false);
                  }
                }}
              >
                <Icon name="sync" size={16} /> {syncing ? 'Syncing' : 'Sync now'}
              </button>
            </div>
          </>
        ) : data.vault.available === false ? (
          <p className="muted">
            An automatic copy of everything, as plain files in your own GitHub.<span className="rough-tag">Soon</span> Until then, Export makes the same copy any time.
          </p>
        ) : (
          <p className="muted">Off. Add GITHUB_TOKEN and VAULT_REPO secrets on the server to turn it on.</p>
        )}
      </section>

      )}

      {show('shortcut') && (
      <section className="section" style={{ gap: 10 }}>
        <p className="muted">Add a task from anywhere on your iPhone: by asking Siri, from the Action button, or from a Home Screen icon. It takes about two minutes to set up.</p>
        <ol className="sc-steps">
          <li>
            <b>Start a shortcut.</b> Open the Shortcuts app, tap +, and name it something easy to say, like “Add to my list.”
          </li>
          <li>
            <b>Ask what to add.</b> Search for the <i>Ask for Input</i> action and add it. Type a question in it, like “What’s on your mind?”
          </li>
          <li>
            <b>Send it here.</b> Add <i>Get Contents of URL</i>, then paste this address in place of the URL:
            <CopyField value={endpoint} />
          </li>
          <li>
            <b>Fill in the details.</b> In that same action, tap the arrow to see more. Set <i>Method</i> to POST. Under <i>Headers</i>, add one called <code>Authorization</code> and paste this as its value:
            <CopyField value={`Bearer ${data.captureToken}`} secret />
            Under <i>Request Body</i>, choose JSON, add a text field called <code>text</code>, and set its value to <i>Provided Input</i>.
          </li>
          <li>
            <b>Try it.</b> Tap ▶ and type something. It lands in your tasks, and a date or #area you type works just like in the app.
          </li>
        </ol>
        <p className="muted small">Then say “Hey Siri, add to my list,” put it on your Action button, or tap Share › Add to Home Screen in the shortcut’s settings for an icon.</p>
        <p className="muted small">Keep the key private, since anyone with it can add tasks for you. If it gets out, make a new one, and the old one stops working.</p>
        <div>
          <button
            className="btn sm ghost"
            onClick={async () => {
              if (!confirm('Make a new key? The old one stops working.')) return;
              await act({ path: '/api/settings/capture-token/rotate' });
            }}
          >
            New key
          </button>
        </div>
      </section>

      )}

      {show('signin') && <AccountSection />}
    </div>
  );
}

function CopyField({ value, secret }: { value: string; secret?: boolean }) {
  const ui = useUI();
  const [show, setShow] = useState(!secret);
  return (
    <div className="field-row" style={{ flexWrap: 'nowrap' }}>
      <input className="input" readOnly value={show ? value : '•'.repeat(24)} onFocus={(e) => show && e.target.select()} style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 13 }} />
      {secret && (
        <button className="btn sm ghost" onClick={() => setShow((s) => !s)}>
          {show ? 'Hide' : 'Show'}
        </button>
      )}
      <button
        className="btn sm"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          ui.toast('Copied');
        }}
      >
        Copy
      </button>
    </div>
  );
}

/** Turn Today's sections on or off and put them in order. */
function TodaySection({ saved, onSave }: { saved: Settings['todayModules']; onSave: (m: TodaySlot[]) => unknown }) {
  const [layout, setLayout] = useState(() => todayLayout(saved));
  useEffect(() => setLayout(todayLayout(saved)), [saved]);
  const save = (next: TodaySlot[]) => {
    setLayout(next);
    void onSave(next);
  };
  return (
    <section className="section" id="modules">
      <h2 className="h2">Today</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Choose what shows on Today and in what order. Widgets bring in bits from around the app, and some modules come in sizes: 1x is a short strip, 2x shows more. Drag the handle to reorder.
      </p>
      <SortableList
        items={layout}
        keyOf={(m) => m.id}
        labelOf={(m) => TODAY_MODULES[m.id]}
        onReorder={save}
        className="rows"
        itemClassName="row module-row"
        render={(m, grip) => {
          const label = TODAY_MODULES[m.id];
          return (
            <>
              {grip}
              <button
                type="button"
                role="switch"
                aria-checked={m.on}
                aria-label={`Show ${label}`}
                className={`switch${m.on ? ' on' : ''}`}
                onClick={() => save(layout.map((x) => (x.id === m.id ? { ...x, on: !x.on } : x)))}
              >
                <span />
              </button>
              <span className={`row-title${m.on ? '' : ' faint'}`}>{label}</span>
              {TODAY_WIDGETS.includes(m.id) && <span className="small faint">Widget</span>}
              {SIZED_MODULES[m.id] && (
                <SizePicker
                  label={label}
                  value={m.size ?? SIZED_MODULES[m.id]!}
                  disabled={!m.on}
                  onPick={(size) => save(layout.map((x) => (x.id === m.id ? { ...x, size } : x)))}
                />
              )}
            </>
          );
        }}
      />
    </section>
  );
}

/** 1x or 2x: how tall a module is on Today. */
function SizePicker({ label, value, disabled, onPick }: { label: string; value: ModuleSize; disabled?: boolean; onPick: (s: ModuleSize) => unknown }) {
  return (
    <span className="size-seg" role="radiogroup" aria-label={`${label} size`}>
      {MODULE_SIZES.map((sz) => (
        <button key={sz} type="button" role="radio" aria-checked={value === sz} className={value === sz ? 'on' : ''} disabled={disabled} onClick={() => onPick(sz)}>
          {sz}
        </button>
      ))}
    </span>
  );
}

/** Weather: where, which units, and how much of it Today shows. */
function WeatherSection({ data, set }: { data: Settings; set: (body: Partial<Settings>) => unknown }) {
  const layout = todayLayout(data.todayModules);
  const slot = layout.find((m) => m.id === 'weather')!;
  const save = (next: Partial<TodaySlot>) => set({ todayModules: layout.map((m) => (m.id === 'weather' ? { ...m, ...next } : m)) });
  return (
    <>
      <section className="section" id="location" style={{ gap: 10 }}>
        <h2 className="h2">Location</h2>
        <LocationPicker value={data.weatherLocation} onPick={(weatherLocation) => set({ weatherLocation })} />
      </section>

      <section className="section" id="units" style={{ gap: 12 }}>
        <h2 className="h2">Units</h2>
        <div className="unit-rows">
          <span className="small muted">Temperature</span>
          <div className="seg" role="group" aria-label="Temperature unit">
            {(['F', 'C'] as const).map((u) => (
              <button key={u} className={(data.weatherUnit ?? 'F') === u ? 'on' : ''} onClick={() => set({ weatherUnit: u })}>
                °{u}
              </button>
            ))}
          </div>
          <span className="small muted">Wind</span>
          <div className="seg" role="group" aria-label="Wind speed unit">
            {(['mph', 'kmh'] as const).map((u) => (
              <button key={u} className={(data.windUnit ?? 'mph') === u ? 'on' : ''} onClick={() => set({ windUnit: u })}>
                {u === 'kmh' ? 'km/h' : 'mph'}
              </button>
            ))}
          </div>
        </div>
        <p className="small faint" style={{ margin: 0 }}>
          Times are 12 or 24 hour, set in Date & Time.
        </p>
      </section>

      <section className="section" id="weather-today" style={{ gap: 10 }}>
        <h2 className="h2">On Today</h2>
        <div className="row module-row" style={{ borderBottom: 0, paddingLeft: 0 }}>
          <button
            type="button"
            role="switch"
            aria-checked={slot.on}
            aria-label="Show weather on Today"
            className={`switch${slot.on ? ' on' : ''}`}
            onClick={() => save({ on: !slot.on })}
          >
            <span />
          </button>
          <span className={`row-title${slot.on ? '' : ' faint'}`}>Show weather</span>
          <SizePicker label="Weather" value={slot.size ?? '1x'} disabled={!slot.on} onPick={(size) => save({ size })} />
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          1x is a short line with now, high, and low. 2x adds the next eight hours. Tap it on Today for the full forecast.
        </p>
      </section>

      <a className="small faint" href="https://open-meteo.com/" target="_blank" rel="noreferrer">
        Weather data by Open-Meteo.com
      </a>
    </>
  );
}

/** Pick the weather location: search a town or ZIP code, or use where you are now. */
function LocationPicker({ value, onPick }: { value: Place | null; onPick: (p: Place | null) => unknown }) {
  const [editing, setEditing] = useState(!value);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<(Place & { detail: string })[]>([]);
  const [note, setNote] = useState('');
  useEffect(() => setEditing(!value), [value]);
  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      void searchPlaces(q).then((r) => {
        if (!live) return;
        setResults(r);
        setNote(r.length ? '' : 'No places found. Try a town or ZIP code.');
      });
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q]);
  const pick = (p: Place | null) => {
    void onPick(p);
    setQ('');
    setResults([]);
    setNote('');
    setEditing(false);
  };

  if (value && !editing) {
    return (
      <div className="field-row" style={{ alignItems: 'center' }}>
        <Icon name="pin" size={16} className="faint" />
        <span>{value.name}</span>
        <button className="btn ghost sm" onClick={() => setEditing(true)}>
          Change
        </button>
        <button className="btn ghost sm" onClick={() => pick(null)}>
          Remove
        </button>
      </div>
    );
  }
  return (
    <div className="location-picker">
      <div className="field-row">
        <input
          className="input"
          style={{ flex: '1 1 220px' }}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Town or ZIP code"
          aria-label="Weather location"
          autoComplete="off"
        />
        {'geolocation' in navigator && (
          <button
            className="btn"
            onClick={() => {
              setNote('Finding you…');
              navigator.geolocation.getCurrentPosition(
                (pos) => pick({ name: 'Current location', lat: pos.coords.latitude, lon: pos.coords.longitude }),
                () => setNote('Location access is off for this app'),
                { timeout: 10_000 },
              );
            }}
          >
            <Icon name="pin" size={15} /> Use my location
          </button>
        )}
        {value && (
          <button className="btn ghost" onClick={() => setEditing(false)}>
            Cancel
          </button>
        )}
      </div>
      {results.length > 0 && (
        <ul className="rows">
          {results.map((r) => (
            <li key={`${r.lat},${r.lon}`}>
              <button className="row" style={{ width: '100%', textAlign: 'left' }} onClick={() => pick({ name: r.name, lat: r.lat, lon: r.lon })}>
                <span className="row-title">{r.name}</span>
                {r.detail && <span className="small muted">{r.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="small muted">{note}</p>}
    </div>
  );
}

const CAL_COLORS = ['#3E5FCB', '#1F6F68', '#C2417A', '#B4532A', '#7A4FB5', '#2F7D32'];

type CalendarRow = { id: string; name: string; color: string; link: string };

/** Google calendars by their private iCal links. Read-only; the link is never shown again in full. */
function CalendarsSection() {
  const { data: cals } = useApi<CalendarRow[]>('/api/calendars');
  const act = useAct();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [color, setColor] = useState(CAL_COLORS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const nextColor = (c: string) => CAL_COLORS[(CAL_COLORS.indexOf(c) + 1) % CAL_COLORS.length];

  return (
    <section className="section" id="calendars" style={{ gap: 10 }}>
      <h2 className="h2">Connected calendars</h2>
      <p className="small muted">
        Optional. Your own events live in the app’s calendar. Connect a Google or iCloud calendar to see its events alongside them. Connected calendars are read-only.
      </p>
      {!!cals?.length && (
        <ul className="rows">
          {cals.map((c) => (
            <li key={c.id} className="row" style={{ gap: 12 }}>
              <button
                className="cal-swatch"
                style={{ background: c.color }}
                aria-label={`Change ${c.name}'s color`}
                onClick={() => act({ path: `/api/calendars/${c.id}`, method: 'PATCH', body: { color: nextColor(c.color) } })}
              />
              <span className="person-main">
                <input
                  key={c.name}
                  className="plain-input row-title"
                  defaultValue={c.name}
                  aria-label="Calendar name"
                  onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && act({ path: `/api/calendars/${c.id}`, method: 'PATCH', body: { name: e.target.value.trim() } })}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
                <span className="small faint">{c.link}</span>
              </span>
              <button
                className="btn ghost sm"
                onClick={() => confirm(`Disconnect ${c.name}?`) && act({ path: `/api/calendars/${c.id}`, method: 'DELETE' })}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="small muted">{note}</p>}
      {adding ? (
        <form
          className="cal-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim() || !url.trim() || busy) return;
            setBusy(true);
            setError('');
            try {
              const r = await act({ path: '/api/calendars', body: { name: name.trim(), url: url.trim(), color } });
              setNote(r.pending ? `${name.trim()} is connected. Google is busy right now, so its events will show up in a few minutes.` : '');
              setName('');
              setUrl('');
              setColor(nextColor(color));
              setAdding(false);
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="field-row">
            <input className="input" style={{ flex: '1 1 160px' }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, like Family" aria-label="Calendar name" />
            <div className="swatches" role="radiogroup" aria-label="Color">
              {CAL_COLORS.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} className={`swatch sm${color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
              ))}
            </div>
          </div>
          <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Secret address in iCal format" aria-label="Calendar link" autoComplete="off" />
          <p className="small faint">
            In Google Calendar on a computer: Settings, pick the calendar, Integrate calendar, then copy the secret address in iCal format.
          </p>
          {error && <p className="small" style={{ color: 'var(--danger)' }}>{error}</p>}
          <div className="field-row">
            <button className="btn primary" type="submit" disabled={busy || !name.trim() || !url.trim()}>
              {busy ? 'Checking…' : 'Connect'}
            </button>
            <button className="btn ghost" type="button" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setAdding(true)}>
          <Icon name="plus" size={15} /> Connect a calendar
        </button>
      )}
    </section>
  );
}


/** Appearance as a short menu: each row says what you've got now. */
/** Date & Time: how dates and times are written, and your time zone. */
/**
 * Settings that live on this device (see lib/prefs), plus rows that are planned but not built yet ("Soon").
 * Each page is a list of groups; each row either changes a preference right away or says what's coming.
 */
type PrefRow =
  | { kind: 'switch'; pref: BoolPref; label: string; note?: string }
  | { kind: 'seg'; pref: SegPref; label: string; note?: string; options: [string | number, string, boolean?][] }
  | { kind: 'soon'; label: string; note: string }
  | { kind: 'info'; label: string; note?: string; value: () => string };
type BoolPref = { [K in keyof Prefs]: Prefs[K] extends boolean ? K : never }[keyof Prefs];
type SegPref = Exclude<keyof Prefs, BoolPref>;
type PrefPage = { lead: string; device?: boolean; groups: { h: string; rows: PrefRow[]; after?: 'soundTest' }[] };

const deviceName = () => {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'This computer';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) && !/Edg\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'a browser';
  return `${os}, ${br}`;
};

const PREF_PAGES: Record<string, PrefPage> = {
  accessibility: {
    lead: 'Make the app easier to see, read, and use.',
    device: true,
    groups: [
      {
        h: 'Motion',
        rows: [
          { kind: 'seg', pref: 'motion', label: 'Reduce motion', note: 'Turn off growing, sliding, and other movement.', options: [['device', 'Match device'], ['reduce', 'Always']] },
          { kind: 'switch', pref: 'finish', label: 'Finish moment', note: 'The little celebration when you check something off.' },
        ],
      },
      {
        h: 'Reading',
        rows: [
          { kind: 'seg', pref: 'textSize', label: 'Text size', options: [['sm', 'Smaller'], ['md', 'Default'], ['lg', 'Larger'], ['xl', 'Largest']] },
          { kind: 'switch', pref: 'bold', label: 'Bolder text', note: 'Heavier type everywhere, including the thin titles.' },
          { kind: 'switch', pref: 'easyRead', label: 'Easy-read font', note: 'Atkinson Hyperlegible, made so letters are hard to mix up.' },
        ],
      },
      {
        h: 'Seeing',
        rows: [
          { kind: 'switch', pref: 'contrast', label: 'More contrast', note: 'Darker text and stronger lines.' },
          { kind: 'switch', pref: 'colorSafe', label: 'Don’t rely on color', note: 'Areas shown only as a color also show their name.' },
          { kind: 'switch', pref: 'bigTargets', label: 'Bigger tap targets', note: 'More room around rows, checks, and buttons.' },
        ],
      },
    ],
  },
  language: {
    lead: 'Where your week starts, with the app’s language and number format coming later.',
    device: true,
    groups: [
      { h: 'Language', rows: [{ kind: 'soon', label: 'App language', note: 'English for now. Spanish and French are likely first.' }] },
      {
        h: 'Region',
        rows: [
          { kind: 'seg', pref: 'weekStart', label: 'Week starts on', note: 'For the calendar’s weeks and month grid.', options: [[0, 'Sunday'], [1, 'Monday'], [6, 'Saturday']] },
          { kind: 'soon', label: 'Number format', note: '1,234.5 or 1.234,5.' },
        ],
      },
    ],
  },
  sound: {
    lead: 'A soft sound or a little buzz when you get things done.',
    device: true,
    groups: [
      {
        h: 'Sounds',
        rows: [
          { kind: 'switch', pref: 'soundCheck', label: 'Checking off a task', note: 'A soft tick when something is done.' },
          { kind: 'switch', pref: 'soundClear', label: 'Finishing your day', note: 'A gentle chime when the last thing on Today is done.' },
          {
            kind: 'seg',
            pref: 'soundStyle',
            label: 'Sound style',
            note: 'Tap one to hear it. The ones marked ✦ come with Doin’ More.',
            options: [['soft', 'Soft'], ['wood', 'Wooden'], ['retro', 'Retro'], ['chime', 'Chime', true], ['marimba', 'Marimba', true], ['bubble', 'Bubble', true], ['pluck', 'Pluck', true], ['kalimba', 'Kalimba', true]],
          },
        ],
        after: 'soundTest',
      },
      {
        h: 'Touch',
        rows: [{ kind: 'switch', pref: 'haptics', label: 'Haptics', note: 'A light buzz on checks and switches. Android only for now; iPhone browsers don’t allow it yet.' }],
      },
    ],
  },
  defaults: {
    lead: 'Where the app opens.',
    device: true,
    groups: [
      {
        h: 'Opening',
        rows: [{ kind: 'seg', pref: 'startScreen', label: 'Start screen', note: 'The screen you land on when you open the app.', options: [['/', 'Today'], ['/tasks', 'Tasks'], ['/calendar', 'Calendar'], ['/notes', 'Notes']] }],
      },
      {
        h: 'New things',
        rows: [
          { kind: 'soon', label: 'Default area', note: 'Pre-pick an area for new tasks and events.' },
          { kind: 'soon', label: 'Swipe actions', note: 'What a swipe left or right does on a task.' },
        ],
      },
    ],
  },
  privacy: {
    lead: 'Keep what’s private, private.',
    groups: [
      {
        h: 'Lock',
        rows: [
          { kind: 'soon', label: 'App lock', note: 'Ask for Face ID or your passkey when the app opens.' },
          { kind: 'soon', label: 'Blur when switching apps', note: 'Hide your screen in the app switcher.' },
        ],
      },
      {
        h: 'Hidden',
        rows: [
          { kind: 'soon', label: 'Private areas', note: 'Keep chosen areas out of search, recaps, and Today’s glance.' },
          { kind: 'soon', label: 'Clear recent searches', note: '' },
        ],
      },
    ],
  },

};

function PrefsSection({ id }: { id: string }) {
  const supporter = useSupporter();
  const [moreHint, setMoreHint] = useState(false);
  const page = PREF_PAGES[id];
  const prefs = usePrefs();
  // Only what works today gets a row; what's planned gathers into one quiet line at the end.
  const built = page.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => r.kind !== 'soon') })).filter((g) => g.rows.length);
  const later = page.groups.flatMap((g) => g.rows.filter((r) => r.kind === 'soon').map((r) => r.label.charAt(0).toLowerCase() + r.label.slice(1)));
  return (
    <>
      <p className="rough-lead">
        {page.lead}
        {page.device && <span className="pref-device"> These only apply to the phone or computer you’re using now.</span>}
      </p>
      {built.map((g) => (
        <section className="section" key={g.h} id={`group-${slug(g.h)}`}>
          <h2 className="h2">{g.h}</h2>
          <ul className="rows pref-rows" data-no-grow>
            {g.rows.map((r) => (
              <li key={r.label} id={`opt-${slug(r.label)}`} className={`pref-row${r.kind === 'seg' ? ' stack' : ''}`}>
                <span className="person-main">
                  <span className="row-title">
                    {r.label}
                  </span>
                  {r.note && <span className="small faint">{r.note}</span>}
                </span>
                {r.kind === 'switch' && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs[r.pref]}
                    aria-label={r.label}
                    className={`switch${prefs[r.pref] ? ' on' : ''}`}
                    onClick={() => {
                      setPref(r.pref, !prefs[r.pref]);
                      if (r.pref === 'haptics' && !prefs.haptics) navigator.vibrate?.(12);
                      if (r.pref === 'soundCheck' && !prefs.soundCheck) tick();
                      if (r.pref === 'soundClear' && !prefs.soundClear) chime();
                    }}
                  >
                    <span />
                  </button>
                )}
                {r.kind === 'seg' && (
                  <div className="seg wrap" role="radiogroup" aria-label={r.label}>
                    {r.options.map(([v, l, paid]) => (
                      <button
                        key={String(v)}
                        type="button"
                        role="radio"
                        aria-checked={prefs[r.pref] === v}
                        className={`${prefs[r.pref] === v ? 'on' : ''}${paid && !supporter ? ' paid-off' : ''}`}
                        onClick={() => {
                          // Anyone can hear a supporter sound; choosing one comes with Doin' More.
                          if (r.pref === 'soundStyle') tick(v as Prefs['soundStyle']);
                          if (paid && !supporter) return setMoreHint(true);
                          setPref(r.pref, v as never);
                        }}
                      >
                        {paid ? `✦ ${l}` : l}
                      </button>
                    ))}
                  </div>
                )}
                {r.kind === 'info' && <span className="small muted">{r.value()}</span>}
              </li>
            ))}
          </ul>
          {g.after === 'soundTest' && moreHint && !supporter && (
            <p className="small muted more-hint">
              That one comes with Doin’ More. <Link to="/settings/more">See what’s included</Link>
            </p>
          )}
          {g.after === 'soundTest' && (
            <div className="sound-test">
              <button type="button" className="btn ghost sm" onClick={() => tick()}>
                <Icon name="check" size={14} /> Play the tick
              </button>
              <button type="button" className="btn ghost sm" onClick={() => chime()}>
                <Icon name="sparkle" size={14} /> Play the chime
              </button>
            </div>
          )}
        </section>
      ))}
      {later.length > 0 && (
        <p className="small faint pref-later">
          Coming later: {later.length > 1 ? `${later.slice(0, -1).join(', ')}${later.length > 2 ? ',' : ''} and ${later[later.length - 1]}` : later[0]}.
        </p>
      )}
    </>
  );
}

/**
 * Notifications: turn them on for this device, send a test, and choose what comes through. What you choose is kept
 * on the server, since that's what sends them; whether this device gets them is up to this device.
 */
type PushInfo = {
  publicKey: string;
  devices: { endpoint: string; device: string; added: string }[];
  prefs: {
    events: number | null;
    tasks: boolean;
    daybreak: string | null;
    recap: boolean;
    quiet: boolean;
    quietFrom: string;
    quietTo: string;
  };
};
const keyBytes = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

function NotificationsSection() {
  const { data, refetch } = useApi<PushInfo>('/api/push', ['push']);
  const [mine, setMine] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const perm = supported ? Notification.permission : 'default';

  useEffect(() => {
    if (!supported) return setMine(null);
    void navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((s) => setMine(s?.endpoint ?? null));
  }, [supported]);
  const on = !!mine && !!data?.devices.some((d) => d.endpoint === mine);

  const turnOn = async () => {
    if (!data) return;
    setBusy(true);
    setNote(null);
    try {
      const p = await Notification.requestPermission();
      if (p !== 'granted') {
        setNote('Notifications weren’t allowed. You can change that in your phone’s Settings › Notifications.');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(data.publicKey) }));
      await api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON(), device: deviceName() } });
      setMine(sub.endpoint);
      await refetch();
    } catch {
      setNote('That didn’t work. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };
  const turnOff = async () => {
    setBusy(true);
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } });
      await sub.unsubscribe().catch(() => {});
    }
    setMine(null);
    await refetch();
    setBusy(false);
  };
  const test = async () => {
    setBusy(true);
    const r = await api<{ sent: number }>('/api/push/test', { method: 'POST' }).catch(() => ({ sent: 0 }));
    setNote(r.sent ? 'Sent. It should appear in a few seconds.' : 'Nothing was sent. Try turning notifications off and on again here.');
    setBusy(false);
  };
  const setP = async (patch: Partial<PushInfo['prefs']>) => {
    await api('/api/push/prefs', { method: 'PATCH', body: patch });
    await refetch();
  };
  const p = data?.prefs;
  const { data: recapSet } = useRecapSettings();
  const rh = recapSet?.recapHour ?? 18;
  const recapWhen = `${['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][recapSet?.recapDay ?? 0]} at ${rh === 0 ? 'midnight' : rh === 12 ? 'noon' : `${rh % 12} ${rh < 12 ? 'AM' : 'PM'}`}`;

  return (
    <>
      <p className="rough-lead">Reminders and nudges, when you want them.</p>
      <section className="section" id="push">
        <h2 className="h2">This device</h2>
        <div className="push-status">
          {!supported ? (
            isIOS() && !standalone() ? (
              <p>
                <b>Add the app to your Home Screen first.</b> In Safari, tap Share, then Add to Home Screen, then open Doin’ My Best from there and come back here.
              </p>
            ) : (
              <p>This browser can’t show notifications.</p>
            )
          ) : perm === 'denied' ? (
            <p>Notifications are turned off for this app. You can turn them back on in your device’s settings.</p>
          ) : on ? (
            <>
              <p>
                <b>On for this device.</b>
              </p>
              <div className="push-actions">
                <button type="button" className="btn sm" disabled={busy} onClick={test}>
                  Send a test
                </button>
                <button type="button" className="btn ghost sm" disabled={busy} onClick={turnOff}>
                  Turn off here
                </button>
              </div>
            </>
          ) : (
            <>
              <p>Get reminders on {deviceName().split(',')[0]}.</p>
              <button type="button" className="btn primary" disabled={busy || mine === undefined || !data} onClick={turnOn}>
                Turn on notifications
              </button>
            </>
          )}
          {note && <p className="small muted push-note">{note}</p>}
        </div>
        {!!data?.devices.length && (
          <p className="small faint">
            On for: {data.devices.map((d) => d.device + (d.endpoint === mine ? ' (this one)' : '')).join(', ')}
          </p>
        )}
      </section>
      {p && (
        <>
          <section className="section" id="reminders">
            <h2 className="h2">Reminders</h2>
            <ul className="rows pref-rows" data-no-grow>
              <li className="pref-row stack">
                <span className="person-main">
                  <span className="row-title">Events</span>
                  <span className="small faint">A heads-up before things on your calendar.</span>
                </span>
                <div className="seg wrap" role="radiogroup" aria-label="Event reminders">
                  {(
                    [
                      [null, 'Off'],
                      [0, 'At start'],
                      [5, '5 min'],
                      [10, '10 min'],
                      [30, '30 min'],
                    ] as const
                  ).map(([v, l]) => (
                    <button key={l} type="button" role="radio" aria-checked={p.events === v} className={p.events === v ? 'on' : ''} onClick={() => setP({ events: v })}>
                      {l}
                    </button>
                  ))}
                </div>
              </li>
              <PushSwitch label="Tasks with a time" note="When a task’s time comes." on={p.tasks} set={(v) => setP({ tasks: v })} />
            </ul>
          </section>
          <section className="section" id="nudges">
            <h2 className="h2">Nudges</h2>
            <ul className="rows pref-rows" data-no-grow>
              <PushSwitch label="Daybreak" note="A morning nudge to plan your day." on={!!p.daybreak} set={(v) => setP({ daybreak: v ? '08:00' : null })}>
                {p.daybreak && <input type="time" className="input push-time" value={p.daybreak} onChange={(e) => e.target.value && setP({ daybreak: e.target.value })} aria-label="Daybreak time" />}
              </PushSwitch>
              <PushSwitch label="Recap" note={`${recapWhen}, when your week in review is ready.`} on={p.recap} set={(v) => setP({ recap: v })} />
              <PushSwitch label="Quiet hours" note="Nothing comes through in this window." on={p.quiet} set={(v) => setP({ quiet: v })}>
                {p.quiet && (
                  <span className="push-range">
                    <input type="time" className="input push-time" value={p.quietFrom} onChange={(e) => e.target.value && setP({ quietFrom: e.target.value })} aria-label="Quiet from" />
                    <span className="small faint">to</span>
                    <input type="time" className="input push-time" value={p.quietTo} onChange={(e) => e.target.value && setP({ quietTo: e.target.value })} aria-label="Quiet until" />
                  </span>
                )}
              </PushSwitch>
            </ul>
          </section>
        </>
      )}
    </>
  );
}

function PushSwitch({ label, note, on, set, children }: { label: string; note: string; on: boolean; set: (v: boolean) => void; children?: React.ReactNode }) {
  return (
    <li className="pref-row wrap-row">
      <span className="person-main">
        <span className="row-title">{label}</span>
        <span className="small faint">{note}</span>
      </span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? ' on' : ''}`} onClick={() => set(!on)}>
        <span />
      </button>
      {children && <div className="push-extra">{children}</div>}
    </li>
  );
}

function DatesSection({ data, set }: { data: Settings; set: (b: Partial<Settings>) => Promise<unknown> }) {
  // A sample a couple of weeks out, so the choices show real dates rather than "Today".
  const sample = addDays(today(), 14);
  const ymd = sample.split('-').map(Number);
  const samples: Record<'short' | 'us' | 'eu' | 'iso', string> = {
    short: parseDate(sample).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    us: `${ymd[1]}/${ymd[2]}`,
    eu: `${ymd[2]}/${ymd[1]}`,
    iso: sample,
  };
  return (
    <section className="section">
      <div className="dates-pick" id="date-format">
        <h2 className="h2">Date format</h2>
        <div className="seg wrap" role="group" aria-label="Date format">
          {(['short', 'us', 'eu', 'iso'] as const).map((f) => (
            <button key={f} className={(data.dateFormat ?? 'short') === f ? 'on' : ''} onClick={() => set({ dateFormat: f })}>
              {samples[f]}
            </button>
          ))}
        </div>
        <span className="small faint">Nearby days still read Today, Tomorrow, or the day of the week. Page titles keep the month written out.</span>
      </div>
      <div className="dates-pick" id="clock">
        <h2 className="h2">Clock</h2>
        <div className="seg" role="group" aria-label="Clock">
          {(['12', '24'] as const).map((c) => (
            <button key={c} className={(data.clock ?? '12') === c ? 'on' : ''} onClick={() => set({ clock: c })}>
              {c === '12' ? '3:30 PM' : '15:30'}
            </button>
          ))}
        </div>
      </div>
      <TimeZonePick value={data.tz} onPick={(tz) => set({ tz })} />
    </section>
  );
}

/** Every zone this browser knows, for the picker. */
const ALL_ZONES: string[] = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone');
  } catch {
    return [];
  }
})();
/** Just the city, like New York, or Indiana, Indianapolis for the zones that have a region in the middle. */
const zoneLabel = (tz: string) => (tz.includes('/') ? tz.split('/').slice(1) : [tz]).join(', ').replaceAll('_', ' ');
const nowIn = (tz: string) => {
  try {
    return new Date().toLocaleTimeString(undefined, { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
};

/** Time zone: when your day turns over, and when reminders and recaps arrive. Type to search, or use this device's. */
function TimeZonePick({ value, onPick }: { value?: string; onPick: (tz: string) => void }) {
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const current = value || device;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length ? ALL_ZONES.filter((z) => words.every((w) => z.toLowerCase().replaceAll('_', ' ').includes(w))).slice(0, 8) : [];
  return (
    <div className="dates-pick" id="time-zone">
      <h2 className="h2">Time zone</h2>
      <div className="tz-now">
        <span>
          <b>{zoneLabel(current)}</b>
          <span className="small faint"> · {nowIn(current)}</span>
        </span>
        {!open && (
          <button className="btn sm ghost" onClick={() => setOpen(true)}>
            Change
          </button>
        )}
      </div>
      {current !== device && !open && (
        <button className="small tz-device" onClick={() => onPick(device)}>
          This device is in {zoneLabel(device)}. Use that instead?
        </button>
      )}
      {open && (
        <div className="tz-search">
          <input
            className="input"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search a city, like Chicago or London"
            aria-label="Search time zones"
          />
          {matches.length > 0 && (
            <ul className="tz-list" role="listbox" aria-label="Time zones">
              {matches.map((z) => (
                <li key={z}>
                  <button
                    role="option"
                    aria-selected={z === current}
                    onClick={() => {
                      onPick(z);
                      setOpen(false);
                      setQ('');
                    }}
                  >
                    <span>{zoneLabel(z)}</span>
                    <span className="small faint">{nowIn(z)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="field-row">
            <button
              className="btn sm"
              onClick={() => {
                onPick(device);
                setOpen(false);
                setQ('');
              }}
            >
              Use this device’s
            </button>
            <button className="btn sm ghost" onClick={() => (setOpen(false), setQ(''))}>
              Nevermind
            </button>
          </div>
        </div>
      )}
      <span className="small faint">Decides when your day turns over, and when reminders and your weekly recap arrive.</span>
    </div>
  );
}

/** A quick read of each look's current choice, for the Appearance tiles. */
function lookHints(data: Settings): Record<string, string> {
  const mode = data.theme === 'system' ? 'matches your device' : data.theme === 'dark' ? 'dark' : 'light';
  return {
    theme: `${presetById(data.themePreset).name}, ${mode}`,
    fonts: `${FONTS[data.headerFont]?.label ?? 'Quicksand'} and ${BODY_FONTS[data.bodyFont ?? 'inter']?.label ?? 'Inter'}`,
    line: `${data.timelineStyle === 'none' ? 'Plain line' : (styleById(data.timelineStyle ?? 'comet')?.name ?? 'Comet')}, ${
      FIGURES.find((f) => f.id === data.dotStyle)?.name.toLowerCase() ?? `${(DOTS.find((d) => d.id === (data.dotStyle ?? 'classic'))?.name ?? 'Classic').toLowerCase()} dot`
    }`,
    finish: FINISHES.find((d) => d.id === (data.finishStyle ?? 'pop'))?.name ?? 'Pop',
    recaplook: RECAPS.find((d) => d.id === (data.recapLook ?? 'classic'))?.name ?? 'Classic',
    intro: { daily: 'Once a day', always: 'Every open', off: 'Off' }[data.introMode ?? 'daily'],
    icon: 'Classic',
  };
}

/* ---------- Settings › Data › Devices ---------- */

type Device = { id: string; name: string; kind: 'phone' | 'tablet' | 'computer' | 'other'; signedIn: string; lastSeen: string; current: boolean };

/** “Just now,” “3 hours ago,” “Yesterday,” or a date. */
function whenAgo(iso: string) {
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.round(ms / 60_000);
  if (min < 15) return 'just now';
  if (min < 60) return `${min} minutes ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 14) return `${d} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d > 300 ? 'numeric' : undefined });
}

/** Every phone and computer signed in to this account, with a way to sign each one out. */
function DevicesSection() {
  const { data, refetch } = useApi<{ devices: Device[] }>('/api/auth/devices', ['devices']);
  const ui = useUI();
  const [busy, setBusy] = useState<string | null>(null);
  const list = data?.devices ?? [];
  const others = list.filter((d) => !d.current);
  const icon = (k: Device['kind']): IconName => (k === 'phone' || k === 'tablet' ? 'phone' : 'laptop');
  const signOut = async (d: Device) => {
    setBusy(d.id);
    try {
      await api(`/api/auth/devices/${d.id}`, { method: 'DELETE' });
      ui.toast(`Signed out ${d.name}`);
      await refetch();
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="section" style={{ gap: 12 }}>
      <p className="muted" style={{ margin: 0 }}>
        Every phone and computer signed in to your account. Don’t recognize one, or done with an old one? Sign it out here.
      </p>
      {!data ? null : !list.length ? (
        <p className="muted small">You’re on {deviceName()}. Signed-in devices show up here once you sign in with your email or a passkey.</p>
      ) : (
        <ul className="rows device-rows">
          {list.map((d) => (
            <li key={d.id} className="device-row">
              <span className="device-ic">
                <Icon name={icon(d.kind)} size={18} />
              </span>
              <span className="device-text">
                <b>{d.name}</b>
                <span className="small muted">
                  {d.current ? 'This device' : `Last used ${whenAgo(d.lastSeen)}`} · Signed in {whenAgo(d.signedIn) === 'just now' ? 'just now' : new Date(d.signedIn).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </span>
              </span>
              {!d.current && (
                <button type="button" className="btn sm ghost" disabled={busy === d.id} onClick={() => void signOut(d)}>
                  {busy === d.id ? 'Signing out' : 'Sign out'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {others.length > 1 && (
        <div>
          <button
            type="button"
            className="btn sm ghost"
            onClick={async () => {
              await api('/api/auth/sign-out-others', { method: 'POST' });
              ui.toast('Signed out everywhere else');
              await refetch();
            }}
          >
            Sign out all the others
          </button>
        </div>
      )}
    </section>
  );
}

/* ---------- Settings search ---------- */

/** Everything Settings search can find: groups, tiles, switches and choices on device pages, and the options above. */
export function settingsDocs(): SettingDoc[] {
  const docs: SettingDoc[] = [];
  const tileOf = new Map<string, { g: Group; x: Entry }>();
  for (const g of GROUPS) {
    docs.push({ id: `group-${g.id}`, title: g.label, path: ['Settings'], to: `/settings/${g.id}`, icon: g.icon, color: g.color, words: g.blurb });
    for (const x of g.items) {
      tileOf.set(x.id, { g, x });
      docs.push({
        id: `tile-${x.id}`,
        title: x.label,
        path: [g.label],
        to: x.to,
        action: x.onClick ? x.id : undefined,
        icon: x.icon,
        color: g.color,
        words: SECTIONS.find((s) => s.id === x.id)?.hint,
        feature: x.feature,
        owner: x.owner,
      });
    }
  }
  for (const [page, def] of Object.entries(PREF_PAGES)) {
    const t = tileOf.get(page);
    if (!t) continue;
    for (const grp of def.groups)
      for (const r of grp.rows) {
        if (r.kind === 'soon' || r.kind === 'info') continue;
        docs.push({
          id: `opt-${page}-${slug(r.label)}`,
          title: r.label,
          path: [t.g.label, t.x.label],
          to: t.x.to,
          hash: `opt-${slug(r.label)}`,
          icon: t.x.icon,
          color: t.g.color,
          words: [r.note, grp.h, r.kind === 'seg' ? r.options.map((o) => o[1]).join(' ') : ''].filter(Boolean).join(' '),
          feature: t.x.feature,
          owner: t.x.owner,
        });
      }
  }
  for (const o of OPTION_WORDS) {
    const t = tileOf.get(o.tile);
    if (!t) continue;
    // Words for a whole tile join that tile's own entry, so it doesn't show up twice.
    const tile = docs.find((d) => d.id === `tile-${o.tile}`);
    if (tile && tile.title === o.title) {
      tile.words = [tile.words, o.words].filter(Boolean).join(' ');
      continue;
    }
    docs.push({
      id: `kw-${o.tile}-${slug(o.title)}`,
      title: o.title,
      path: [t.g.label, t.x.label],
      to: t.x.to,
      hash: o.hash,
      icon: t.x.icon,
      color: t.g.color,
      words: o.words,
      feature: t.x.feature,
      owner: t.x.owner,
    });
  }
  return docs;
}

/** Runs a tile that does something instead of opening a page (the tour, Send a message, the fine print). */
export function runSettingsAction(id: string) {
  for (const g of GROUPS) g.items.find((x) => x.id === id)?.onClick?.();
}

/** A small search field on Settings: type and the groups give way to the settings that match. */
function SettingsFind({ q, setQ }: { q: string; setQ: (q: string) => void }) {
  const hits = useSettingsSearch(q, 8);
  const nav = useNavigate();
  const [sel, setSel] = useState(0);
  useEffect(() => setSel(0), [q, hits.length]);
  const listId = 'set-find-results';
  return (
    <div className="set-find">
      <label className="set-find-box">
        <Icon name="search" size={16} />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a setting"
          aria-label="Find a setting"
          role="combobox"
          aria-expanded={!!q.trim()}
          aria-controls={listId}
          aria-activedescendant={hits[sel] ? `set-find-${hits[sel].id}` : undefined}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSel((n) => Math.min(hits.length - 1, n + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSel((n) => Math.max(0, n - 1));
            } else if (e.key === 'Enter' && hits[sel]) {
              e.preventDefault();
              openSetting(hits[sel], nav);
            } else if (e.key === 'Escape') setQ('');
          }}
        />
        {!!q && (
          <button type="button" className="set-find-clear" aria-label="Clear" onClick={() => setQ('')}>
            <Icon name="x" size={14} />
          </button>
        )}
      </label>
      {!!q.trim() && (
        <ul className="set-find-results" id={listId} role="listbox" aria-label="Matching settings">
          {hits.map((d, i) => (
            <li key={d.id} id={`set-find-${d.id}`} role="option" aria-selected={i === sel}>
              <button
                type="button"
                tabIndex={-1}
                className={`set-find-row${i === sel ? ' sel' : ''}`}
                style={{ '--group': d.color } as CSSProperties}
                onMouseEnter={() => setSel(i)}
                onClick={() => openSetting(d, nav)}
              >
                <span className="set-ic">
                  <Icon name={d.icon as IconName} size={18} />
                </span>
                <span className="set-find-text">
                  <b>{d.title}</b>
                  <span className="small muted">{d.path.join(' › ')}</span>
                </span>
                <Icon name="chevron" size={15} className="faint" />
              </button>
            </li>
          ))}
          {!hits.length && <li className="small muted set-find-none">Nothing by that name. Try another word, like “font” or “sound.”</li>}
        </ul>
      )}
    </div>
  );
}
