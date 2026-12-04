import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { AuthError, queryClient } from './api';
import './styles.css';

// Paint the saved look before data arrives, so there's no flash on open.
try {
  const accent = localStorage.getItem('pos-accent');
  const theme = localStorage.getItem('pos-theme');
  if (accent) document.documentElement.style.setProperty('--accent', accent);
  if (theme) document.documentElement.dataset.theme = theme;
} catch {}

queryClient.getQueryCache().subscribe((e) => {
  if (e.type === 'updated' && e.query.state.error instanceof AuthError && e.query.queryKey[0] !== 'auth') {
    queryClient.invalidateQueries({ queryKey: ['auth'] });
  }
});

registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
