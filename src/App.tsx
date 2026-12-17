import { is24, setClock24 } from './lib/clock';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom';
import { BASE, type Item, type TaskItem, api, dateFormat, setDateFormat, settleAccount } from './api';
import { forgetDevice } from './lib/cache';
import { type CaptureKind, CaptureModal, type CapturePreset, CaptureSheet, Palette } from './components/Capture';
import { Icon, type IconName } from './components/Icon';
import { BrandMark } from './components/BrandMark';
import { TaskDrawer } from './components/ItemDrawer';
import { LoginPage } from './pages/Login';
import { CatchUpPage } from './features/catchup';
import { NewMenu, PlusButton, useChoose } from './features/plus';
import { TodayPage } from './pages/Today';
import { DaybreakPage } from './features/daybreak/Daybreak';
import { applyBodyFont, applyFont, useSettings } from './settings';
import { UIProvider, useIsMobile } from './ui';
import { ContextMenuHost } from './components/ContextMenu';
import { BulkBar } from './components/BulkBar';
import { Shortcuts } from './components/Shortcuts';
import { applyPreset, presetBg, presetById, setCustomTheme } from './features/looks/themes';
import { SUPPORTER_FINISHES } from './features/looks/finishIds';
import { useSupporter } from './lib/supporter';
import { useKept } from './features/collection/useUnlocked';
import './features/looks/looks.css';
import { MessagesPage, useUnread } from './features/messages';
import { FEATURES, useFeatures } from './features/registry';
import { RainWatch } from './features/weather/Weather';
import { RecapPage } from './features/recap';
import { UnlockMoment } from './features/collection/UnlockMoment';
import { heroActive, landOn, listenForGrowLinks, useHeroTarget } from './lib/grow';
import { DEFAULT_TABS, TAB_CHOICES, chosenTabs } from './features/tabs';
import { getPrefs } from './lib/prefs';

/*
 * Pages load as they're needed, so the first screen (Today) isn't held up by everything else. Once the app
 * has settled, the main tabs load in the background, so switching to them is still instant.
 */
const loadFeaturesHub = () => import('./pages/FeaturesHub');
const FeaturesHub = lazy(() => loadFeaturesHub().then((m) => ({ default: m.FeaturesHub })));
const loadHobbies = () => import('./pages/Hobbies');
const HobbiesPage = lazy(() => loadHobbies().then((m) => ({ default: m.HobbiesPage })));
const loadNotes = () => import('./pages/Notes');
const DailyPage = lazy(() => loadNotes().then((m) => ({ default: m.DailyPage })));
const GoPage = lazy(() => loadNotes().then((m) => ({ default: m.GoPage })));
const NewNotePage = lazy(() => loadNotes().then((m) => ({ default: m.NewNotePage })));
const NotePage = lazy(() => loadNotes().then((m) => ({ default: m.NotePage })));
const NotesPage = lazy(() => loadNotes().then((m) => ({ default: m.NotesPage })));
const loadPeople = () => import('./pages/People');
const PeoplePage = lazy(() => loadPeople().then((m) => ({ default: m.PeoplePage })));
const PersonPage = lazy(() => loadPeople().then((m) => ({ default: m.PersonPage })));
const loadSettings = () => import('./pages/Settings');
const SettingsPage = lazy(() => loadSettings().then((m) => ({ default: m.SettingsPage })));
const loadTasks = () => import('./pages/Tasks');
const AreaTasksPage = lazy(() => loadTasks().then((m) => ({ default: m.AreaTasksPage })));
const TaskPage = lazy(() => loadTasks().then((m) => ({ default: m.TaskPage })));
const TasksPage = lazy(() => loadTasks().then((m) => ({ default: m.TasksPage })));
const loadGroceries = () => import('./pages/Groceries');
const GroceriesPage = lazy(() => loadGroceries().then((m) => ({ default: m.GroceriesPage })));
const ListRedirect = lazy(() => loadGroceries().then((m) => ({ default: m.ListRedirect })));
const loadDayView = () => import('./features/dayview/DayView');
const DayViewPage = lazy(() => loadDayView().then((m) => ({ default: m.DayViewPage })));
const loadCalendar = () => import('./pages/Calendar');
const CalendarPage = lazy(() => loadCalendar().then((m) => ({ default: m.CalendarPage })));
const EventPage = lazy(() => loadCalendar().then((m) => ({ default: m.EventPage })));
const loadBreather = () => import('./features/play/Breather');
const BreatherPage = lazy(() => loadBreather().then((m) => ({ default: m.BreatherPage })));
const loadExport = () => import('./pages/Export');
const ExportPage = lazy(() => loadExport().then((m) => ({ default: m.ExportPage })));
const loadAbout = () => import('./pages/About');
const AboutPage = lazy(() => loadAbout().then((m) => ({ default: m.AboutPage })));
const loadTaskViews = () => import('./pages/TaskViews');
const AllTasksPage = lazy(() => loadTaskViews().then((m) => ({ default: m.AllTasksPage })));
const NoDatePage = lazy(() => loadTaskViews().then((m) => ({ default: m.NoDatePage })));
const RepeatingPage = lazy(() => loadTaskViews().then((m) => ({ default: m.RepeatingPage })));
const StatusPage = lazy(() => loadTaskViews().then((m) => ({ default: m.StatusPage })));
const OverduePage = lazy(() => loadTaskViews().then((m) => ({ default: m.OverduePage })));
const loadWeatherPage = () => import('./features/weather/WeatherPage');
const WeatherPage = lazy(() => loadWeatherPage().then((m) => ({ default: m.WeatherPage })));
const loadHabitsPage = () => import('./features/habits/HabitsPage');
const HabitsPage = lazy(() => loadHabitsPage().then((m) => ({ default: m.HabitsPage })));
const loadCollection = () => import('./features/collection/Collection');
const CollectionPage = lazy(() => loadCollection().then((m) => ({ default: m.CollectionPage })));
export function warmPages() {
  for (const load of [loadFeaturesHub, loadHobbies, loadNotes, loadPeople, loadSettings, loadTasks, loadGroceries, loadDayView, loadCalendar, loadBreather, loadExport, loadAbout, loadTaskViews, loadWeatherPage, loadHabitsPage, loadCollection]) void load().catch(() => {});
}

type AuthState = { registered: boolean; authed: boolean; account?: string | null };

export function App() {
  const qc = useQueryClient();
  const auth = useQuery<AuthState>({
    queryKey: ['auth'],
    queryFn: async () => {
      const state = (await api('/api/auth/state')) as AuthState;
      // A different account than last time on this device: start clean, not on someone else's screens.
      if (settleAccount(state.account)) {
        forgetDevice();
        qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
        location.reload();
      }
      return state;
    },
    staleTime: Infinity,
  });
  if (!auth.data) return null;
  if (!auth.data.authed)
    return <LoginPage registered={auth.data.registered} onDone={() => (location.pathname.endsWith('/signup') ? location.replace(`${import.meta.env.BASE_URL}`) : location.reload())} />;
  return <Shell />;
}

function useTheme() {
  const { data } = useSettings();
  // Doin' More looks only show while you're a supporter; otherwise the original look stands in.
  const supporter = useSupporter();
  const kept = useKept();
  // A look that moved into Doin' More after you earned it stays yours.
  const ok = (id: string) => supporter || !presetById(id).supporter || (!!presetById(id).grandfathered && kept(`theme:${id}`));
  const preset = data?.themePreset && ok(data.themePreset) ? data.themePreset : 'paper';
  const finish = data?.finishStyle && (supporter || !SUPPORTER_FINISHES.has(data.finishStyle)) ? data.finishStyle : 'pop';
  useEffect(() => {
    // Your Home Screen icon: the phone reads this when the app is added to the Home Screen.
    const id = supporter ? (data?.appIcon ?? 'classic') : 'classic';
    const link = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (link) link.href = id === 'classic' ? '/apple-touch-icon.png' : `${BASE}/icons/${id}-180.png`;
  }, [data?.appIcon, supporter]);
  useEffect(() => {
    if (data?.headerFont) {
      applyFont(data.headerFont);
      try {
        localStorage.setItem('pos-font', data.headerFont);
      } catch {}
    }
  }, [data?.headerFont]);
  useEffect(() => {
    if (data?.bodyFont) {
      applyBodyFont(data.bodyFont);
      try {
        localStorage.setItem('pos-body-font', data.bodyFont);
      } catch {}
    }
  }, [data?.bodyFont]);
  useEffect(() => {
    const root = document.documentElement;
    if (data?.accent) {
      root.style.setProperty('--accent', data.accent);
      try {
        localStorage.setItem('pos-accent', data.accent);
      } catch {}
    }
    if (data) {
      setCustomTheme(data.customTheme);
      applyPreset(preset);
      root.dataset.dot = data.dotStyle ?? 'classic';
      root.dataset.finish = finish;
      try {
        localStorage.setItem('pos-preset', preset ?? 'paper');
        localStorage.setItem('pos-custom', JSON.stringify(data.customTheme ?? null));
        localStorage.setItem('pos-dot', data.dotStyle ?? 'classic');
      } catch {}
    }
    // Wait for the saved settings. Deciding before they arrive fell back to the device's dark mode,
    // which flashed dark on open and then remembered dark for the next open too.
    if (!data) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const mode = data?.theme === 'dark' || (data?.theme !== 'light' && mq.matches) ? 'dark' : 'light';
      root.dataset.theme = mode;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', presetBg(preset, mode));
      try {
        localStorage.setItem('pos-theme', mode);
      } catch {}
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [data, data?.accent, data?.theme, preset, finish]);
}

const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Today', icon: 'today' },
  { to: '/tasks', label: 'Tasks', icon: 'tasks' },
  { to: '/calendar', label: 'Calendar', icon: 'calendar' },
  { to: '/notes', label: 'Notes', icon: 'notes' },
];

/** Apple keyboards say ⌘; everything else says Ctrl (the shortcut works with either key). */
const IS_MAC = (() => {
  if (typeof navigator === 'undefined') return true;
  const n = navigator as Navigator & { userAgentData?: { platform?: string } };
  return /mac|iphone|ipad|ipod/i.test(n.userAgentData?.platform || n.platform || n.userAgent);
})();


/**
 * The whole window scrolls, so a new page would open wherever the last one was left.
 * Going somewhere new starts at the top; going Back returns to where you were.
 */
const scrollSpots = new Map<string, number>();
function useScrollReset(key: string, path: string) {
  const how = useNavigationType();
  const current = useRef(key);
  // Remember where each page was as you scroll, before the next page can change the height.
  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    const onScroll = () => scrollSpots.set(current.current, window.scrollY);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useLayoutEffect(() => {
    current.current = key;
  }, [key]);
  useLayoutEffect(() => {
    window.scrollTo(0, how === 'POP' ? (scrollSpots.get(key) ?? 0) : 0);
    // Only a change of page counts; a new ?query on the same page keeps its place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
}

function Shell() {
  useTheme();
  const feats = useFeatures();
  const { data: shellSettings } = useSettings();
  // Today, then the three places you chose (Settings › Experience › Tab bar).
  const tabs = chosenTabs(shellSettings?.tabs ?? undefined, feats.on);
  // The sidebar has room for more than the tab bar: Tasks, Calendar, and Notes always, plus any other tab you chose.
  const sideTabs = [...DEFAULT_TABS.map((id) => TAB_CHOICES.find((t) => t.id === id)!), ...tabs.filter((t) => !DEFAULT_TABS.includes(t.id))];
  const navLinks: { to: string; label: string; icon: IconName }[] = [NAV[0], ...sideTabs];
  const ownLink = (route: string) => sideTabs.some((t) => t.to === route);
  TAB_ORDER.splice(1, 3, ...tabs.map((t) => t.to));
  // Every time label reads this as it renders, so set it before anything below draws.
  if (shellSettings && is24() !== (shellSettings.clock === '24')) setClock24(shellSettings.clock === '24');
  if (shellSettings && dateFormat() !== (shellSettings.dateFormat ?? 'short')) setDateFormat(shellSettings.dateFormat ?? 'short');
  const nav = useNavigate();
  const loc = useLocation();
  const [item, setItem] = useState<Item | null>(null);
  const [palette, setPalette] = useState(false);
  const [capture, setCapture] = useState(false);
  const [kind, setKind] = useState<CaptureKind>('task');
  const [preset, setPreset] = useState<CapturePreset>();
  const [newMenu, setNewMenu] = useState(false);
  const mobile = useIsMobile();
  const sheetInput = useRef<HTMLInputElement>(null);
  const tabbar = useRef<HTMLElement>(null);
  const go = useNavigate();
  useEffect(() => listenForGrowLinks(import.meta.env.BASE_URL.replace(/\/$/, ''), go), [go]);
  // Opening the app fresh lands on the screen you chose (Settings › Your stuff › Defaults); links elsewhere are left alone.
  useEffect(() => {
    const start = getPrefs().startScreen;
    if (start !== '/' && location.pathname.replace(/\/$/, '').endsWith('/os')) go(start, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openItem = useCallback((i: Item) => setItem(i), []);
  const openCapture = useCallback(
    (k?: CaptureKind) => {
      setKind(k ?? 'task');
      // Opened for something specific (the + rings, the New menu, a page's + button): no Task, Note, Jot tabs.
      setPreset((p) => ({ area: k ? (p?.area ?? null) : null, seed: Date.now(), locked: k !== undefined }));
      // On iPhone the keyboard only opens if focus happens during the tap itself.
      if (mobile) sheetInput.current?.focus();
      setCapture(true);
    },
    [mobile],
  );
  // The + rings and New menu pick what and where; a task then opens the capture form in that area.
  const choose = useChoose(
    useCallback(
      (k: 'task' | 'note', area: string | null) => {
        openCapture(k);
        setPreset({ area, seed: Date.now(), locked: true });
      },
      [openCapture],
    ),
  );

  useEffect(() => setItem(null), [loc.pathname]);
  useScrollReset(loc.key, loc.pathname);

  // The day view is its own mode: the app's shortcuts wait until you're back out of it.
  const inDayView = useRef(false);
  inDayView.current = loc.pathname.startsWith('/day/');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (inDayView.current) return;
      const typing = /input|textarea|select/i.test((e.target as HTMLElement).tagName) || (e.target as HTMLElement).isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
      } else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setNewMenu(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Refresh "today" after midnight or when the app comes back to the foreground.
  useEffect(() => {
    const onVis = () => document.visibilityState === 'visible' && window.dispatchEvent(new Event('focus'));
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const isActive = (to: string) => (to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(to));
  const unread = useUnread();

  return (
    <UIProvider onOpenItem={openItem} onOpenCapture={openCapture} onOpenPalette={() => setPalette(true)}>
      <div className="top-shield" aria-hidden="true" />
      <div className="app">
        <a className="skip-link" href="#main" onClick={(e) => (e.preventDefault(), document.getElementById('main')?.focus())}>
          Skip to content
        </a>
        <nav className="sidebar" aria-label="Main">
          <div className="brand">
            <span className="mark">
              <BrandMark size={18} />
            </span>
            <span className="brand-name">Doin’ My Best</span>
          </div>
          <button className="new-btn" onClick={() => setNewMenu(true)} aria-haspopup="dialog" aria-expanded={newMenu}>
            <Icon name="plus" size={16} stroke={2} />
            <span style={{ flex: 1 }}>New</span>
            <kbd>N</kbd>
          </button>
          {navLinks.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={`nav-link${isActive(n.to) ? ' active' : ''}`}>
              <Icon name={n.icon} />
              <span className="label">{n.label}</span>
            </NavLink>
          ))}
          {/* Today, Tasks, Calendar, Notes, and any extra tab you chose; then one Features link for everything else that's turned on. */}
          <NavLink to="/features" className={`nav-link${isActive('/features') || FEATURES.some((f) => feats.on(f.id) && !ownLink(f.route) && isActive(f.route)) ? ' active' : ''}`}>
            <Icon name="box" />
            <span className="label">Features</span>
          </NavLink>
          <div className="spacer" />
          <button className="search-btn" onClick={() => setPalette(true)}>
            <Icon name="search" size={16} />
            <span style={{ flex: 1 }}>Search</span>
            <kbd>{IS_MAC ? '⌘K' : 'Ctrl K'}</kbd>
          </button>
          <NavLink to="/messages" className={`nav-link${isActive('/messages') ? ' active' : ''}`}>
            <Icon name="inbox" />
            <span className="label">Messages</span>
            {unread > 0 && (
              <span className="nav-count" aria-label={`${unread} new`}>
                {unread}
              </span>
            )}
          </NavLink>
          <NavLink to="/settings" className={`nav-link${isActive('/settings') ? ' active' : ''}`}>
            <Icon name="settings" />
            <span className="label">Settings</span>
          </NavLink>
        </nav>

        <main className="main" id="main" tabIndex={-1}>
          <PageMotion>
          <Suspense fallback={<div className="page-loading" />}>
          <Routes>
            <Route path="/" element={<TodayPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/tasks/view/no-date" element={<NoDatePage />} />
            <Route path="/tasks/view/all" element={<AllTasksPage />} />
            <Route path="/tasks/view/repeating" element={<RepeatingPage />} />
            <Route path="/tasks/view/status" element={<StatusPage />} />
            <Route path="/tasks/view/overdue" element={<OverduePage />} />
            <Route path="/tasks/:area" element={<AreaTasksPage />} />
            <Route path="/t/:id" element={<TaskPage />} />
            <Route path="/catch-up" element={<CatchUpPage />} />
            <Route path="/actions" element={<OldActionsLink />} />
            <Route path="/actions/:area" element={<OldAreaLink />} />
            <Route path="/inbox" element={<Navigate to="/tasks/none" replace />} />
            <Route path="/review" element={<Navigate to="/catch-up" replace />} />
            <Route path="/numbers" element={<Navigate to="/tasks" replace />} />
            <Route path="/projects/:id" element={<OldProjectLink />} />
            <Route path="/lists/:id" element={<ListRedirect />} />
            <Route path="/groceries" element={<GroceriesPage />} />
            <Route path="/notes" element={<NotesPage />} />
            <Route path="/notes/new" element={<NewNotePage />} />
            <Route path="/notes/:id" element={<NotePage />} />
            <Route path="/daily/:date" element={<DailyPage />} />
            <Route path="/go/:text" element={<GoPage />} />
            <Route path="/people" element={<PeoplePage />} />
            <Route path="/people/:id" element={<PersonPage />} />
            <Route path="/hobbies" element={<HobbiesPage />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/e/:id" element={<EventPage />} />
            <Route path="/features" element={<FeaturesHub />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/settings/:section" element={<SettingsPage />} />
            <Route path="/settings/:section/:sub" element={<SettingsPage />} />
            <Route path="/more" element={<Navigate to="/settings" replace />} />
            <Route path="/recap" element={<RecapPage />} />
            <Route path="/breather" element={<BreatherPage />} />
            <Route path="/weather" element={<WeatherPage />} />
            <Route path="/export" element={<ExportPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/habits" element={<HabitsPage />} />
            <Route path="/messages" element={<MessagesPage />} />
            <Route path="/collection" element={<CollectionPage />} />
            <Route path="/days" element={<Navigate to="/" replace />} />
            <Route path="/day/:date" element={<DayViewPage />} />
            <Route path="/daybreak" element={<DaybreakPage />} />
            <Route path="*" element={<TodayPage />} />
          </Routes>
          </Suspense>
          </PageMotion>
        </main>
        <UnlockMoment />
        <RainWatch settings={shellSettings} />

        <nav className="tabbar" aria-label="Tabs" ref={tabbar}>
          <TabGlide nav={tabbar} />
          <Tab to="/" icon="today" label="Today" active={isActive('/')} />
          {tabs.slice(0, 1).map((t) => (
            <Tab key={t.id} to={t.to} icon={t.icon} label={t.label} active={t.match.some(isActive)} />
          ))}
          <PlusButton onChoose={choose} />
          {tabs.slice(1).map((t) => (
            <Tab key={t.id} to={t.to} icon={t.icon} label={t.label} active={t.match.some(isActive)} />
          ))}
        </nav>
      </div>

      <ContextMenuHost />
      <BulkBar />
      <Shortcuts />
      <CaptureSheet ref={sheetInput} open={mobile && capture} kind={kind} setKind={setKind} preset={preset} onClose={() => setCapture(false)} />
      {!mobile && capture && <CaptureModal kind={kind} setKind={setKind} preset={preset} onClose={() => setCapture(false)} />}
      {newMenu && <NewMenu onChoose={choose} onClose={() => setNewMenu(false)} />}
      {palette && <Palette onClose={() => setPalette(false)} />}
      {item && <TaskDrawer task={item as TaskItem} onClose={() => setItem(null)} />}
    </UIProvider>
  );
}

/**
 * Screens arrive with a little movement, so changing places feels like going somewhere. Tabs slide in from the
 * side of the tab you tapped; going deeper slides in from the right; going back, from the left; anything else
 * fades. A new ?query on the same screen doesn't move. Off when the phone asks for less motion.
 */
/** The tabs in order, kept in step with the ones you chose, so screens slide toward the tab you tapped. */
const TAB_ORDER = ['/', '/tasks', '/calendar', '/notes'];
const tabOf = (path: string) => {
  if (path === '/' ) return 0;
  return TAB_ORDER.findIndex((t, i) => i > 0 && (path === t || path.startsWith(`${t}/`)));
};
function PageMotion({ children }: { children: React.ReactNode }) {
  const loc = useLocation();
  const how = useNavigationType();
  const prev = useRef(loc.pathname);
  const dir = useRef('fade');
  if (prev.current !== loc.pathname) {
    const a = tabOf(prev.current);
    const b = tabOf(loc.pathname);
    const topA = a >= 0 && prev.current === TAB_ORDER[a];
    const topB = b >= 0 && loc.pathname === TAB_ORDER[b];
    dir.current = heroActive()
      ? 'still'
      : topA && topB ? (b > a ? 'from-right' : 'from-left') : how === 'POP' ? 'from-left' : loc.pathname.split('/').length > prev.current.split('/').length || (!topB && topA)
          ? 'from-right'
          : loc.pathname.split('/').length < prev.current.split('/').length
            ? 'from-left'
            : 'fade';
    prev.current = loc.pathname;
  }
  // Whatever screen this is, it's what a tapped row or square grows into; coming back, that row lands home.
  const hero = useHeroTarget<HTMLDivElement>('page');
  useLayoutEffect(() => landOn(loc.pathname, hero.current ?? document), [loc.pathname, hero]);
  return (
    <div key={loc.pathname} ref={hero} className={`page-motion ${dir.current}`}>
      {children}
    </div>
  );
}

/**
 * The floating bar's highlight: one soft capsule that glides to whichever tab you're on (with a little
 * spring), and fades out on screens that aren't a tab. While you scroll down the page, the bar tucks smaller,
 * and it comes back as soon as you scroll up.
 */
function TabGlide({ nav }: { nav: React.RefObject<HTMLElement | null> }) {
  const loc = useLocation();
  const pill = useRef<HTMLSpanElement>(null);
  const place = useCallback((animate = true) => {
    const bar = nav.current;
    const p = pill.current;
    if (!bar || !p) return;
    const tab = bar.querySelector<HTMLElement>('.tab.active');
    if (!animate) p.style.transition = 'none';
    if (tab) {
      p.style.left = `${tab.offsetLeft - 4}px`;
      p.style.width = `${tab.offsetWidth + 8}px`;
      p.style.opacity = '1';
    } else p.style.opacity = '0';
    if (!animate) {
      void p.offsetWidth;
      p.style.transition = '';
    }
  }, [nav]);
  const placed = useRef(false);
  useLayoutEffect(() => {
    place(placed.current);
    placed.current = true;
  }, [loc.pathname, place]);
  useEffect(() => {
    const bar = nav.current;
    if (!bar) return;
    // Keep it lined up while the bar changes size (tucking, turning the phone).
    const ro = new ResizeObserver(() => place(false));
    ro.observe(bar);
    const settle = (e: TransitionEvent) => e.target === bar && place();
    bar.addEventListener('transitionend', settle);
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (y > lastY + 6 && y > 80) bar.classList.add('tucked');
      else if (y < lastY - 6 || y < 40) bar.classList.remove('tucked');
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      ro.disconnect();
      bar.removeEventListener('transitionend', settle);
      window.removeEventListener('scroll', onScroll);
    };
  }, [nav, place]);
  // A new screen starts with the bar at full size.
  useEffect(() => nav.current?.classList.remove('tucked'), [loc.pathname, nav]);
  // While you're typing, the bar steps out of the way, however the field got focus (a tap, or a link that focuses it).
  useEffect(() => {
    const bar = nav.current;
    if (!bar) return;
    const isField = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return !!el && (/^(input|textarea|select)$/i.test(el.tagName) || el.isContentEditable) && !bar.contains(el);
    };
    const on = (e: FocusEvent) => {
      if (isField(e.target) && matchMedia('(pointer: coarse)').matches) bar.classList.add('typing');
    };
    const off = () => {
      // Moving between fields keeps it tucked away; it comes back once nothing is being typed in.
      window.setTimeout(() => {
        if (!isField(document.activeElement)) bar.classList.remove('typing');
      }, 60);
    };
    document.addEventListener('focusin', on);
    document.addEventListener('focusout', off);
    return () => {
      document.removeEventListener('focusin', on);
      document.removeEventListener('focusout', off);
    };
  }, [nav]);
  return <span className="tab-glide" ref={pill} aria-hidden="true" />;
}

/** Links from when tasks were called actions: /actions/work and /actions?area=work. */
function OldAreaLink() {
  const { area } = useParams();
  return <Navigate to={`/tasks/${encodeURIComponent(area!)}`} replace />;
}

function OldActionsLink() {
  const area = new URLSearchParams(useLocation().search).get('area');
  return <Navigate to={area ? `/tasks/${encodeURIComponent(area)}` : '/tasks'} replace />;
}

function OldProjectLink() {
  const { id } = useParams();
  return <Navigate to={`/t/${id}`} replace />;
}

function Tab({ to, icon, label, active, dot }: { to: string; icon: IconName; label: string; active: boolean; dot?: string }) {
  return (
    <Link to={to} className={`tab${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined} aria-label={dot ? `${label}, ${dot}` : undefined}>
      {/* Where you are: the icon sits in a soft pill, drawn a touch bolder, with the label in the accent. */}
      <span className="tab-ic">
        <Icon name={icon} size={23} stroke={active ? 2.1 : 1.75} />
      </span>
      {dot && <span className="dot" aria-hidden="true" />}
      <span className="tab-label">{label}</span>
    </Link>
  );
}

