/**
 * The message center: notes from the app, like "Your recap is ready". Opening one marks it read and takes you
 * where it points; the More tab carries a dot while anything is unread.
 */
import { HELLO_EMAIL, HELLO_LINK } from '../pages/About';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, scheduleRefresh, useApi } from '../api';
import { Icon, type IconName } from '../components/Icon';
import { PageHeader } from '../components/PageHeader';
import { useUI } from '../ui';
import { playOnboarding } from './onboarding/Onboarding';
import './messages.css';

export type Message = {
  id: string;
  kind: 'recap' | 'welcome' | 'unlock' | 'news';
  title: string;
  body: string | null;
  link: string | null;
  createdAt: string;
  readAt: string | null;
};
type Inbox = { messages: Message[]; unread: number };

const KEY = ['messages'];

export function useMessages() {
  return useApi<Inbox>('/api/messages', KEY);
}

/** How many are unread, for the More tab's dot and the Messages card. */
export function useUnread() {
  // Only news and recaps count. Welcome notes and unlocks are the app talking about itself; a number for those
  // reads as one more thing you owe, so they wait in Messages quietly.
  return useMessages().data?.messages.filter((m) => !m.readAt && (m.kind === 'news' || m.kind === 'recap')).length ?? 0;
}

const ICONS: Record<Message['kind'], IconName> = { recap: 'sparkle', welcome: 'smile', unlock: 'trophy', news: 'bell' };

function when(iso: string) {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** Changes show at once; the server catches up in the background. */
function useInboxActions() {
  const qc = useQueryClient();
  const ui = useUI();
  const edit = (fn: (m: Message[]) => Message[]) =>
    qc.setQueryData<Inbox>(KEY, (old) => {
      if (!old) return old;
      const messages = fn(old.messages);
      return { messages, unread: messages.filter((m) => !m.readAt).length };
    });
  const send = (path: string, method = 'POST') =>
    api(path, { method })
      .catch(() => ui.toast('That didn’t save. Try again in a moment.'))
      .finally(() => scheduleRefresh());
  const stamp = new Date().toISOString();
  return {
    read: (id: string) => {
      edit((ms) => ms.map((m) => (m.id === id && !m.readAt ? { ...m, readAt: stamp } : m)));
      void send(`/api/messages/${id}/read`);
    },
    readAll: () => {
      edit((ms) => ms.map((m) => (m.readAt ? m : { ...m, readAt: stamp })));
      void send('/api/messages/read-all');
    },
    remove: (id: string) => {
      edit((ms) => ms.filter((m) => m.id !== id));
      void send(`/api/messages/${id}`, 'DELETE');
    },
  };
}

export function MessagesPage() {
  const { data } = useMessages();
  const act = useInboxActions();
  const nav = useNavigate();
  const list = data?.messages ?? [];

  const open = (m: Message) => {
    act.read(m.id);
    if (m.link === '/tour') playOnboarding();
    else if (m.link) nav(m.link);
  };

  return (
    <div className="page narrow">
      <PageHeader
        title="Messages"
        back={{ to: '/settings', label: 'Settings' }}
        actions={
          data && data.unread > 0 ? (
            <button type="button" className="btn ghost sm" onClick={act.readAll}>
              Mark all read
            </button>
          ) : undefined
        }
      />
      {data && list.length === 0 && (
        <section className="section msg-empty">
          <Icon name="inbox" size={28} className="msg-empty-icon" />
          <h2 className="h2">You’re all caught up</h2>
          <p className="muted">When your recap is ready, or there’s something new to share, it’ll show up here.</p>
        </section>
      )}
      {list.length > 0 && (
        <ul className="msg-list">
          {list.map((m) => (
            <li key={m.id} className={`msg${m.readAt ? '' : ' unread'}`}>
              <button type="button" className="msg-open" onClick={() => open(m)}>
                <span className="msg-icon" aria-hidden="true">
                  <Icon name={ICONS[m.kind] ?? 'bell'} size={18} />
                </span>
                <span className="msg-main">
                  <span className="msg-title">
                    {!m.readAt && <i className="msg-dot" aria-label="New" />}
                    {m.title}
                  </span>
                  {m.body && <span className="msg-body">{m.body}</span>}
                  <span className="msg-when">{when(m.createdAt)}</span>
                </span>
              </button>
              <button type="button" className="msg-remove" onClick={() => act.remove(m.id)} aria-label={`Delete “${m.title}”`} title="Delete">
                <Icon name="x" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <a className="msg-hello" href={HELLO_LINK}>
        <Icon name="heart" size={16} />
        <span>
          <b>Say hello</b>
          <span className="msg-hello-line">Questions or ideas? Send a note to {HELLO_EMAIL}.</span>
        </span>
        <Icon name="chevronRight" size={16} className="msg-hello-go" />
      </a>
    </div>
  );
}
