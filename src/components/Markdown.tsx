import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';

marked.setOptions({ gfm: true, breaks: true });

function toHtml(md: string) {
  const withLinks = md.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target: string, label?: string) => {
    const t = target.trim();
    return `<a class="wikilink" href="/go/${encodeURIComponent(t)}">${(label ?? t).replace(/</g, '&lt;')}</a>`;
  });
  return DOMPurify.sanitize(marked.parse(withLinks, { async: false }) as string);
}

export function MarkdownView({ body }: { body: string }) {
  const nav = useNavigate();
  const html = useMemo(() => toHtml(body), [body]);
  return (
    <div
      className="md"
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest('a');
        if (!a) return;
        const href = a.getAttribute('href') ?? '';
        if (href.startsWith('/')) {
          e.preventDefault();
          e.stopPropagation();
          nav(href);
        } else {
          a.setAttribute('target', '_blank');
          a.setAttribute('rel', 'noreferrer');
        }
      }}
    />
  );
}

/**
 * Reads as rendered markdown; click to edit. Saves after a short pause and on blur.
 * [[Links]] point at projects (by A-number or title), people, or notes.
 */
export function MarkdownEditor({
  value,
  onSave,
  placeholder = 'Write something',
  startEditing = false,
  minHeight = 160,
}: {
  value: string;
  onSave: (body: string) => Promise<unknown> | void;
  placeholder?: string;
  startEditing?: boolean;
  minHeight?: number;
}) {
  const [editing, setEditing] = useState(startEditing);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const last = useRef(value);

  useEffect(() => {
    if (!editing && value !== last.current) {
      setDraft(value);
      last.current = value;
    }
  }, [value, editing]);

  const grow = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(minHeight, el.scrollHeight)}px`;
  };
  useEffect(() => {
    if (editing) {
      grow();
      ref.current?.focus();
    }
  }, [editing]);

  const flush = (text: string) => {
    window.clearTimeout(timer.current);
    if (text !== last.current) {
      last.current = text;
      void onSave(text);
    }
  };

  if (!editing) {
    return (
      <div
        className={`editable${draft.trim() ? '' : ' empty-body'}`}
        style={{ minHeight: Math.min(minHeight, 120) }}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a')) return;
          setEditing(true);
        }}
        role="button"
        tabIndex={0}
        aria-label="Edit"
        onKeyDown={(e) => e.key === 'Enter' && setEditing(true)}
      >
        {draft.trim() ? <MarkdownView body={draft} /> : placeholder}
      </div>
    );
  }
  return (
    <textarea
      ref={ref}
      className="editor"
      value={draft}
      placeholder={placeholder}
      onChange={(e) => {
        setDraft(e.target.value);
        grow();
        window.clearTimeout(timer.current);
        const text = e.target.value;
        timer.current = window.setTimeout(() => flush(text), 800);
      }}
      onBlur={() => {
        flush(draft);
        setEditing(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur();
      }}
    />
  );
}

/** /go/:text → find the project, person, or note a [[link]] names. */
export async function resolveTarget(text: string): Promise<string | null> {
  const t = await api<{ type: string; id: string } | null>(`/api/resolve?text=${encodeURIComponent(text)}`);
  if (!t) return null;
  if (t.type === 'project') return `/projects/${t.id}`;
  if (t.type === 'person') return `/people/${t.id}`;
  return `/notes/${t.id}`;
}
