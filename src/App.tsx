import { fmtMinutes, is24, setClock24 } from './lib/clock';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { type Item, type TaskItem, api, useApi } from './api';
import { type CaptureKind, CaptureModal, type CapturePreset, CaptureSheet, Palette } from './components/Capture';
import { Icon, type IconName } from './components/Icon';
import { PageHeader } from './components/PageHeader';
import { BrandMark } from './components/BrandMark';
import { TaskDrawer } from './components/ItemDrawer';
import { HobbiesPage } from './pages/Hobbies';
import { LoginPage } from './pages/Login';
import { DailyPage, GoPage, NewNotePage, NotePage, NotesPage } from './pages/Notes';
import { PeoplePage, PersonPage } from './pages/People';
import { SettingsPage } from './pages/Settings';
import { AreaTasksPage, TaskPage, TasksPage } from './pages/Tasks';
import { GroceriesPage, ListRedirect, groceriesNote } from './pages/Groceries';
import type { ListT } from './pages/Hobbies';
import { CatchUpPage } from './features/catchup';
import { NewMenu, PlusButton, useChoose } from './features/plus';
import { TodayPage } from './pages/Today';
import { DayViewPage } from './features/dayview/DayView';
import { CalendarPage, EventPage } from './pages/Calendar';
import { applyBodyFont, applyFont, useSettings } from './settings';
import { UIProvider, useIsMobile, useUI } from './ui';
import { applyPreset, presetBg } from './features/looks/themes';
import './features/looks/looks.css';
import { MessagesPage, useMessages, useUnread } from './features/messages';
import { playOnboarding } from './features/onboarding/Onboarding';
import { type FeatureId, useFeatures } from './features/registry';
import { BreatherPage } from './features/play/Breather';
import { useForecast, RainWatch } from './features/weather/Weather';
import { ExportPage } from './pages/Export';
import { AboutPage } from './pages/About';
import { AllTasksPage, NoDatePage } from './pages/TaskViews';
import './pages/more-tiles.css';
import { WeatherPage } from './features/weather/WeatherPage';
import { conditions } from './lib/weather';
import { RecapPage, useRecapSettings } from './features/recap';
import { HabitsPage } from './features/habits/HabitsPage';
import { CollectionPage } from './features/collection/Collection';
import { UnlockMoment } from './features/collection/UnlockMoment';
import { setDevMode, useCollection, useDevMode } from './features/collection/useUnlocked';

type AuthState = { registered: boolean; authed: boolean };

export function App() {
  const auth = useQuery<AuthState>({
    queryKey: ['auth'],
    queryFn: () => api('/api/auth/state'),
    staleTime: Infinity,
  });
  if (!auth.data) return null;
  if (!auth.data.authed) return <LoginPage registered={auth.data.registered} onDone={() => location.reload()} />;
  return <Shell />;
}

function useTheme() {
  const { data } = useSettings();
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
      applyPreset(data.themePreset);
      root.dataset.dot = data.dotStyle ?? 'classic';
      root.dataset.finish = data.finishStyle ?? 'pop';
      try {
        localStorage.setItem('pos-preset', data.themePreset ?? 'paper');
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
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', presetBg(data?.themePreset, mode));
      try {
        localStorage.setItem('pos-theme', mode);
      } catch {}
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [data, data?.accent, data?.theme]);
}

const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Today', icon: 'today' },
  { to: '/tasks', label: 'Tasks', icon: 'tasks' },
  { to: '/calendar', label: 'Calendar', icon: 'calendar' },
  { to: '/notes', label: 'Notes', icon: 'notes' },
  { to: '/people', label: 'People', icon: 'people' },
  { to: '/hobbies', label: 'Hobbies', icon: 'hobbies' },
];

/** Sidebar links that belong to a feature go away when it's off. */
const NAV_FEATURE: Record<string, FeatureId> = { '/people': 'people', '/hobbies': 'hobbies' };

function Shell() {
  useTheme();
  const feats = useFeatures();
  const { data: shellSettings } = useSettings();
  // Every time label reads this as it renders, so set it before anything below draws.
  if (shellSettings && is24() !== (shellSettings.clock === '24')) setClock24(shellSettings.clock === '24');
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
      (area: string | null) => {
        openCapture('task');
        setPreset({ area, seed: Date.now(), locked: true });
      },
      [openCapture],
    ),
  );

  useEffect(() => setItem(null), [loc.pathname]);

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
          {NAV.filter((n) => !NAV_FEATURE[n.to] || feats.on(NAV_FEATURE[n.to])).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={`nav-link${isActive(n.to) ? ' active' : ''}`}>
              <Icon name={n.icon} />
              <span className="label">{n.label}</span>
            </NavLink>
          ))}
          <div className="spacer" />
          <button className="search-btn" onClick={() => setPalette(true)}>
            <Icon name="search" size={16} />
            <span style={{ flex: 1 }}>Search</span>
            <kbd>⌘K</kbd>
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

        <main className="main">
          <Routes>
            <Route path="/" element={<TodayPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/tasks/view/no-date" element={<NoDatePage />} />
            <Route path="/tasks/view/all" element={<AllTasksPage />} />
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
            <Route path="*" element={<TodayPage />} />
          </Routes>
        </main>
        <UnlockMoment />
        <RainWatch settings={shellSettings} />

        <nav className="tabbar" aria-label="Tabs">
          <Tab to="/" icon="today" label="Today" active={isActive('/')} />
          <Tab to="/tasks" icon="tasks" label="Tasks" active={['/tasks', '/t/', '/catch-up'].some(isActive)} />
          <PlusButton onChoose={choose} />
          <Tab to="/calendar" icon="calendar" label="Calendar" active={['/calendar', '/e/'].some(isActive)} />
          <Tab to="/notes" icon="notes" label="Notes" active={['/notes', '/daily'].some(isActive)} />
        </nav>
      </div>

      <CaptureSheet ref={sheetInput} open={mobile && capture} kind={kind} setKind={setKind} preset={preset} onClose={() => setCapture(false)} />
      {!mobile && capture && <CaptureModal kind={kind} setKind={setKind} preset={preset} onClose={() => setCapture(false)} />}
      {newMenu && <NewMenu onChoose={choose} onClose={() => setNewMenu(false)} />}
      {palette && <Palette onClose={() => setPalette(false)} />}
      {item && <TaskDrawer task={item as TaskItem} onClose={() => setItem(null)} />}
    </UIProvider>
  );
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
      <Icon name={icon} size={24} />
      {dot && <span className="dot" aria-hidden="true" />}
      {label}
    </Link>
  );
}

function MorePage() {
  const ui = useUI();
  const { data: people } = useApi<{ id: string }[]>('/api/people');
  const { data: recap } = useRecapSettings();
  const { data: settings } = useSettings();
  const { data: wx } = useForecast(settings);
  const { data: inbox } = useMessages();
  const { data: coll } = useCollection();
  const { data: homeLists } = useApi<ListT[]>('/api/lists?section=home');
  const dev = useDevMode();
  const place = settings?.weatherLocation;
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const hour = (h: number) => (h === 12 && !is24() ? 'noon' : fmtMinutes(h * 60));
  const items: { to: string; label: string; icon: IconName; note: string }[] = [
    {
      to: '/notes',
      label: 'Notes',
      icon: 'notes',
      note: 'Dailies, event agendas, and general notes',
    },
    {
      to: '/people',
      label: 'People',
      icon: 'people',
      note: people ? (people.length === 1 ? '1 person' : `${people.length} people`) : 'Who you know',
    },
    {
      to: '/weather',
      label: 'Weather',
      icon: 'cloudSun',
      note: !place ? 'Set a location' : wx ? `${Math.round(wx.temp)}° · ${conditions(wx.code, wx.day).label}` : `Forecast for ${place.name}`,
    },
    {
      to: '/groceries',
      label: 'Groceries',
      icon: 'cart',
      note: groceriesNote(homeLists),
    },
    {
      to: '/hobbies',
      label: 'Hobbies',
      icon: 'hobbies',
      note: 'Lists for the fun stuff',
    },
    {
      to: '/recap',
      label: 'Weekly recap',
      icon: 'sparkle',
      note: recap ? `${DAYS[recap.recapDay]}s at ${hour(recap.recapHour)}` : 'Your week, wrapped',
    },
    {
      to: '/breather',
      label: 'Breather',
      icon: 'leaf',
      note: 'Fidgets and tiny puzzles',
    },
    {
      to: '/collection',
      label: 'Collection',
      icon: 'trophy',
      note: coll ? `${coll.found} of ${coll.total} found` : 'What you’ve earned',
    },
    {
      to: '/messages',
      label: 'Messages',
      icon: 'inbox',
      note: !inbox ? 'Notes from the app' : inbox.unread ? `${inbox.unread} new` : 'All caught up',
    },
    {
      to: '/settings',
      label: 'Settings',
      icon: 'settings',
      note: 'Looks, your day, people, and more',
    },
  ];
  // Small icon-only tiles, a few to one card's space.
  const minis: { to: string; label: string; icon: IconName }[] = [
    { to: '/export', label: 'Export', icon: 'download' },
    { to: '/about', label: 'About', icon: 'info' },
  ];
  return (
    <div className="page narrow">
      <PageHeader title="More" />
      <div className="more-grid">
        {items.map((i) => (
          <Link key={i.to} to={i.to} className="area-card more-card">
            <Icon name={i.icon} size={22} className="area-icon" />
            <span className="area-name">{i.label}</span>
            <span className="small muted">{i.note}</span>
          </Link>
        ))}
        <div className="more-minis">
          {minis.map((m) => (
            <Link key={m.to} to={m.to} className="more-mini" aria-label={m.label} title={m.label}>
              <Icon name={m.icon} size={22} />
            </Link>
          ))}
          <button type="button" className="more-mini" onClick={playOnboarding} aria-label="Intro tour" title="Intro tour">
            <Icon name="guide" size={22} />
          </button>
          {/* Sending a message comes later; for now it says so. */}
          <button
            type="button"
            className="more-mini"
            onClick={() => ui.toast('Messaging is coming soon. Thanks for wanting to reach out.')}
            aria-label="Send a message"
            title="Send a message"
          >
            <Icon name="chat" size={22} />
          </button>
        </div>
      </div>
      {/* Temporary, for testing: everything unlocked on this device. */}
      <label className="dev-toggle">
        <input type="checkbox" checked={dev} onChange={(e) => setDevMode(e.target.checked)} />
        <span>
          <b>Dev mode</b> <span className="muted">Unlock everything on this device, for testing</span>
        </span>
      </label>
    </div>
  );
}
