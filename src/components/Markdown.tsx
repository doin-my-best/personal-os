import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Icon, type IconName } from './Icon';

marked.setOptions({ gfm: true, breaks: true });

function withWikilinks(md: string) {
  return md.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target: string, label?: string) => {
    const t = target.trim();
    return `<a class="wikilink" href="/go/${encodeURIComponent(t)}">${(label ?? t).replace(/</g, '&lt;')}</a>`;
  });
}

function toHtml(md: string, inline = false) {
  const html = inline ? (marked.parseInline(withWikilinks(md), { async: false }) as string) : (marked.parse(withWikilinks(md), { async: false }) as string);
  // Task-list checkboxes are tappable.
  return DOMPurify.sanitize(html.replace(/<input (checked="" )?disabled="" type="checkbox"/g, (_m, c) => `<input ${c ?? ''}type="checkbox"`));
}

const CHECK_LINE = /^(\s*(?:[-*+]|\d+[.)])\s+)\[( |x|X)\]/;

/** Flip the nth "- [ ]" checkbox in the source. */
export function toggleCheckbox(md: string, index: number) {
  let n = -1;
  return md
    .split('\n')
    .map((line) => {
      const m = line.match(CHECK_LINE);
      if (!m) return line;
      n++;
      if (n !== index) return line;
      return line.replace(CHECK_LINE, `${m[1]}[${m[2] === ' ' ? 'x' : ' '}]`);
    })
    .join('\n');
}

export function MarkdownView({ body, inline, onToggle }: { body: string; inline?: boolean; onToggle?: (index: number) => void }) {
  const nav = useNavigate();
  const html = useMemo(() => toHtml(body, inline), [body, inline]);
  const Tag = inline ? 'span' : 'div';
  return (
    <Tag
      className={inline ? 'md-inline' : 'md'}
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
        const el = e.target as HTMLElement;
        if (el instanceof HTMLInputElement && el.type === 'checkbox') {
          e.stopPropagation();
          if (!onToggle) {
            e.preventDefault();
            return;
          }
          const boxes = [...(e.currentTarget as HTMLElement).querySelectorAll('input[type="checkbox"]')];
          onToggle(boxes.indexOf(el));
          return;
        }
        const a = el.closest('a');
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

type Tool = { label: string; icon?: IconName; text?: string; wrap?: [string, string]; prefix?: string };
const TOOLS: Tool[] = [
  { label: 'Heading', text: 'H', prefix: '## ' },
  { label: 'Bold', text: 'B', wrap: ['**', '**'] },
  { label: 'Italic', text: 'I', wrap: ['_', '_'] },
  { label: 'Bulleted list', icon: 'list', prefix: '- ' },
  { label: 'Numbered list', icon: 'listOrdered', prefix: '1. ' },
  { label: 'Checklist', icon: 'checklist', prefix: '- [ ] ' },
  { label: 'Link to a task, person, or note', icon: 'link', wrap: ['[[', ']]'] },
  { label: 'Quote', icon: 'quote', prefix: '> ' },
];

function applyTool(value: string, start: number, end: number, tool: Tool) {
  if (tool.wrap) {
    const [a, b] = tool.wrap;
    const sel = value.slice(start, end);
    const next = value.slice(0, start) + a + sel + b + value.slice(end);
    return { value: next, start: start + a.length, end: end + a.length };
  }
  // Line prefix: toggle on every selected line.
  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  const lineEnd = value.indexOf('\n', end) === -1 ? value.length : value.indexOf('\n', end);
  const lines = value.slice(lineStart, lineEnd).split('\n');
  const p = tool.prefix!;
  const marker = /^(#{1,6} |[-*+] \[[ xX]\] |[-*+] |\d+\. |> )/;
  const all = lines.every((l) => l.startsWith(p));
  const out = lines.map((l) => (all ? l.slice(p.length) : p + l.replace(marker, ''))).join('\n');
  const next = value.slice(0, lineStart) + out + value.slice(lineEnd);
  // One line: cursor to its end. Several: keep them selected.
  return lines.length === 1
    ? { value: next, start: lineStart + out.length, end: lineStart + out.length }
    : { value: next, start: lineStart, end: lineStart + out.length };
}

/**
 * Reads as formatted text; click to edit (markdown, with a toolbar). Saves after a short pause and on blur.
 * [[Links]] point at tasks (by A-number or title), people, or notes. Checklist boxes can be ticked without editing.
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
  const change = (text: string) => {
    setDraft(text);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => flush(text), 800);
  };

  if (!editing) {
    return (
      <div
        className={`editable${draft.trim() ? '' : ' empty-body'}`}
        style={{ minHeight: Math.min(minHeight, 120) }}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a, input')) return;
          setEditing(true);
        }}
        role="button"
        tabIndex={0}
        aria-label="Edit"
        onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setEditing(true)}
      >
        {draft.trim() ? (
          <MarkdownView
            body={draft}
            onToggle={(i) => {
              const next = toggleCheckbox(draft, i);
              setDraft(next);
              flush(next);
            }}
          />
        ) : (
          placeholder
        )}
      </div>
    );
  }
  return (
    <div className="md-edit">
      <div className="md-toolbar" role="toolbar" aria-label="Formatting">
        {TOOLS.map((t) => (
          <button
            key={t.label}
            type="button"
            aria-label={t.label}
            title={t.label}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              const el = ref.current;
              if (!el) return;
              const r = applyTool(el.value, el.selectionStart, el.selectionEnd, t);
              change(r.value);
              requestAnimationFrame(() => {
                el.focus();
                el.setSelectionRange(r.start, r.end);
                grow();
              });
            }}
          >
            {t.icon ? <Icon name={t.icon} size={16} /> : <span className={`tool-${t.text}`}>{t.text}</span>}
          </button>
        ))}
      </div>
      <textarea
        ref={ref}
        className="editor"
        value={draft}
        placeholder={placeholder}
        onChange={(e) => {
          change(e.target.value);
          grow();
        }}
        onBlur={() => {
          flush(draft);
          setEditing(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur();
          // Keep lists going on Enter.
          if (e.key === 'Enter' && !e.shiftKey) {
            const el = e.currentTarget;
            const pos = el.selectionStart;
            const lineStart = el.value.lastIndexOf('\n', pos - 1) + 1;
            const line = el.value.slice(lineStart, pos);
            const m = line.match(/^(\s*)([-*+] \[[ xX]\] |[-*+] |(\d+)\. |> )/);
            if (!m) return;
            e.preventDefault();
            if (line.trim() === m[2].trim()) {
              // Empty item: end the list.
              const next = el.value.slice(0, lineStart) + el.value.slice(pos);
              change(next);
              requestAnimationFrame(() => el.setSelectionRange(lineStart, lineStart));
              return;
            }
            const marker = m[3] ? `${Number(m[3]) + 1}. ` : m[2].replace(/\[[xX]\]/, '[ ]');
            const insert = `\n${m[1]}${marker}`;
            const next = el.value.slice(0, pos) + insert + el.value.slice(el.selectionEnd);
            change(next);
            requestAnimationFrame(() => {
              el.setSelectionRange(pos + insert.length, pos + insert.length);
              grow();
            });
          }
        }}
      />
    </div>
  );
}

/** /go/:text → find the task, person, or note a [[link]] names. */
export async function resolveTarget(text: string): Promise<string | null> {
  const t = await api<{ type: string; id: string } | null>(`/api/resolve?text=${encodeURIComponent(text)}`);
  if (!t) return null;
  if (t.type === 'task') return `/t/${t.id}`;
  if (t.type === 'person') return `/people/${t.id}`;
  return `/notes/${t.id}`;
}
