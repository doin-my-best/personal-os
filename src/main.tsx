import './styleOrder';
import { applyPrefs } from './lib/prefs';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import { App, warmPages } from './App';
import { preloadEditor } from './components/NoteEditor';
import { AuthError, queryClient } from './api';
import { forgetDevice, persistCache, prefetchTabs, restoreCache } from './lib/cache';
import { type BodyFont, type HeaderFont, applyBodyFont, applyFont } from './settings';
import { applyPreset, setCustomTheme } from './features/looks/themes';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/quicksand/latin-300.css';
import '@fontsource/quicksand/latin-500.css';
import '@fontsource/montserrat/latin-300.css';
import '@fontsource/montserrat/latin-400.css';
import '@fontsource/nunito-sans/latin-300.css';
import '@fontsource/nunito-sans/latin-500.css';
import '@fontsource/manrope/latin-300.css';
import '@fontsource/manrope/latin-500.css';
import '@fontsource/inter/latin-300.css';
import '@fontsource/dm-sans/latin-300.css';
import '@fontsource/dm-sans/latin-500.css';
import '@fontsource/figtree/latin-300.css';
import '@fontsource/figtree/latin-500.css';
import '@fontsource/outfit/latin-300.css';
import '@fontsource/outfit/latin-500.css';
// Body fonts at reading weights. A face only downloads once something on screen uses it.
import '@fontsource/dm-sans/latin-400.css';
import '@fontsource/dm-sans/latin-600.css';
import '@fontsource/figtree/latin-400.css';
import '@fontsource/figtree/latin-600.css';
import '@fontsource/outfit/latin-400.css';
import '@fontsource/outfit/latin-600.css';
import '@fontsource/source-serif-4/latin-400.css';
import '@fontsource/source-serif-4/latin-600.css';
// Theme faces. Each only downloads once a theme or font choice puts it on screen.
import '@fontsource/rajdhani/latin-400.css';
import '@fontsource/rajdhani/latin-500.css';
import '@fontsource/rajdhani/latin-600.css';
import '@fontsource/share-tech-mono/latin-400.css';
import '@fontsource/jost/latin-300.css';
import '@fontsource/jost/latin-400.css';
import '@fontsource/jost/latin-500.css';
import '@fontsource/jost/latin-600.css';
import '@fontsource/cinzel/latin-400.css';
import '@fontsource/cinzel/latin-600.css';
import '@fontsource/michroma/latin-400.css';
import '@fontsource/cinzel-decorative/latin-400.css';
import '@fontsource/cinzel-decorative/latin-700.css';
import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/press-start-2p/latin-400.css';
import '@fontsource/pixelify-sans/latin-500.css';
import '@fontsource/pixelify-sans/latin-600.css';
import '@fontsource/metamorphous/latin-400.css';
import '@fontsource/dotgothic16/latin-400.css';
import '@fontsource/archivo-black/latin-400.css';
import '@fontsource/big-shoulders-stencil-display/latin-700';
import '@fontsource/atkinson-hyperlegible/latin-400.css';
import '@fontsource/atkinson-hyperlegible/latin-700.css';
import '@fontsource/big-shoulders-stencil-display/latin-800';
import '@fontsource/zilla-slab/latin-300.css';
import '@fontsource/zilla-slab/latin-400.css';
import '@fontsource/zilla-slab/latin-500.css';
import './styles.css';
import './features/features.css';
import './features/events.css';
import './press.css';
import { Intro } from './features/intro/Intro';
import { Onboarding } from './features/onboarding/Onboarding';

// No pinch zoom: iOS ignores user-scalable=no, so stop its gesture events and two-finger moves directly.
// A stray pinch was knocking the layout sideways.
{
  const stop = (e: Event) => e.preventDefault();
  document.addEventListener('gesturestart', stop, { passive: false });
  document.addEventListener('gesturechange', stop, { passive: false });
  document.addEventListener('touchmove', (e) => e.touches.length > 1 && e.preventDefault(), { passive: false });
}

// In a Safari tab, a swipe that starts at the screen's very edge goes back or forward a page. A touch that
// begins in the outer few pixels is claimed here so that doesn't happen mid-task. (The home-screen app has no
// such gesture, so this only matters in the browser.)
{
  const EDGE = 14;
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
  if (!standalone)
    document.addEventListener(
      'touchstart',
      (e) => {
        const x = e.touches[0]?.clientX ?? EDGE;
        if (e.touches.length === 1 && (x < EDGE || x > window.innerWidth - EDGE)) e.preventDefault();
      },
      { passive: false },
    );
}

// The top shield on phones only shows its soft edge once the page has scrolled.
{
  const mark = () => document.documentElement.classList.toggle('scrolled', window.scrollY > 4);
  window.addEventListener('scroll', mark, { passive: true });
  mark();
}

// Paint the saved look before data arrives, so there's no flash on open.
try {
  const accent = localStorage.getItem('pos-accent');
  const theme = localStorage.getItem('pos-theme');
  if (accent) document.documentElement.style.setProperty('--accent', accent);
  if (theme) document.documentElement.dataset.theme = theme;
  setCustomTheme(JSON.parse(localStorage.getItem('pos-custom') ?? 'null'));
  applyPreset(localStorage.getItem('pos-preset'));
  document.documentElement.dataset.dot = localStorage.getItem('pos-dot') || 'classic';
  applyFont((localStorage.getItem('pos-font') as HeaderFont) || 'quicksand');
  applyBodyFont((localStorage.getItem('pos-body-font') as BodyFont) || 'inter');
} catch {}

// Open on the last known data, keep it saved as it changes, and warm the other tabs once things are quiet.
restoreCache(queryClient);
persistCache(queryClient);
prefetchTabs(queryClient);
// The editor and the other pages load once the first screen is up, so they're ready before anyone taps.
{
  const idle = (window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  const warm = () => {
    preloadEditor();
    warmPages();
  };
  window.setTimeout(() => (idle ? idle(warm, { timeout: 3000 }) : warm()), 1500);
}

queryClient.getQueryCache().subscribe((e) => {
  if (e.type === 'updated' && e.query.state.error instanceof AuthError && e.query.queryKey[0] !== 'auth') {
    forgetDevice();
    queryClient.invalidateQueries({ queryKey: ['auth'] });
  }
});

// A new version installs in the background, then takes over only while the app is out of sight (switched away
// from or closed), so it never reloads the screen right after it opens.
{
  let waiting = false;
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      waiting = true;
      if (document.visibilityState === 'hidden') updateSW(true);
    },
  });
  document.addEventListener('visibilitychange', () => {
    if (waiting && document.visibilityState === 'hidden') updateSW(true);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <App />
      </BrowserRouter>
      <Intro />
      <Onboarding />
    </QueryClientProvider>
  </StrictMode>,
);

applyPrefs();
