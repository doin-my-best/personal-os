/**
 * The moment something new is yours: a small card slides up ("Unlocked: Garden"), one at a time. It waits for the
 * opening animation and the intro tour to finish, and "Take a look" opens it in your Collection, where a link
 * leads on to the one place it's set.
 */
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, queryClient } from '../../api';
import { introPlaying } from '../intro/Intro';
import { Preview } from './Collection';
import { COLLECTION_KEY, type CollectionItem, type CollectionView, useCollection } from './useUnlocked';

const EYEBROW: Partial<Record<CollectionItem['section'], string>> = {
  badge: 'New badge',
  surprise: 'You found a surprise',
};

/** Mark as celebrated: off the screen at once, saved in the background. */
function seen(id: string) {
  queryClient.setQueryData<CollectionView>(COLLECTION_KEY, (old) =>
    old ? { ...old, items: old.items.map((i) => (i.id === id ? { ...i, fresh: false } : i)) } : old,
  );
  void api('/api/collection/seen', { method: 'POST', body: { ids: [id] } }).catch(() => {});
}

/** Wait while the intro, the tour, or any open sheet or dialog is on screen. */
const busy = () => introPlaying() || !!document.querySelector('.ob, .sheet-capture.open, [role="dialog"]');

export function UnlockMoment() {
  const { data } = useCollection();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [clear, setClear] = useState(!busy());
  const item = data?.items.find((i) => i.fresh && !i.placeholder);

  // Wait out the opening animation and the tour.
  useEffect(() => {
    if (!item) return;
    const t = window.setInterval(() => setClear(!busy()), 800);
    return () => window.clearInterval(t);
  }, [item]);

  // Left alone, it counts as seen after a while and the next one (if any) gets its turn.
  useEffect(() => {
    if (!item || !clear) return;
    const t = window.setTimeout(() => seen(item.id), 12_000);
    return () => window.clearTimeout(t);
  }, [item, clear]);

  if (!item || !clear || pathname.startsWith('/collection')) return null;
  const to = `/collection?item=${encodeURIComponent(item.id)}`;
  return (
    <div className="unlock" role="status" aria-live="polite" key={item.id}>
      <span className="unlock-art" aria-hidden="true">
        <Preview item={item} />
      </span>
      <span className="unlock-main">
        <span className="unlock-eyebrow">{EYEBROW[item.section] ?? 'Unlocked'}</span>
        <span className="unlock-name">{item.name}</span>
        <span className="unlock-hint">{item.section === 'surprise' ? item.hint : 'It’s yours now. Nicely done.'}</span>
        <span className="unlock-actions">
          <button
            type="button"
            className="btn primary sm"
            onClick={() => {
              seen(item.id);
              nav(to);
            }}
          >
            Take a look
          </button>
          <button type="button" className="btn ghost sm" onClick={() => seen(item.id)}>
            Nice
          </button>
        </span>
      </span>
    </div>
  );
}
