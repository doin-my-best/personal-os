import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { BASE, api } from '../api';

marked.setOptions({ gfm: true, breaks: true });

function withWikilinks(md: string) {
  return md.replace(/\[\[(task|note|person|event):([0-9a-f-]{36})\|([^\]]+)\]\]/gi, (_m, type: string, id: string, label: string) =>
    `<a class="wikilink mention" href="${BASE}/go/${type}:${id}">@${label.replace(/</g, '&lt;')}</a>`,
  ).replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target: string, label?: string) => {
    const t = target.trim();
    return `<a class="wikilink" href="${BASE}/go/${encodeURIComponent(t)}">${(label ?? t).replace(/</g, '&lt;')}</a>`;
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
          // In-app links carry the /os prefix; the router adds it back itself.
          nav(href.startsWith(`${BASE}/`) ? href.slice(BASE.length) : href);
        } else {
          a.setAttribute('target', '_blank');
          a.setAttribute('rel', 'noreferrer');
        }
      }}
    />
  );
}

/** /go/:text → find the task, person, or note a [[link]] names. */
export async function resolveTarget(text: string): Promise<string | null> {
  const t = await api<{ type: string; id: string } | null>(`/api/resolve?text=${encodeURIComponent(text)}`);
  if (!t) return null;
  if (t.type === 'task') return `/t/${t.id}`;
  if (t.type === 'person') return `/people/${t.id}`;
  if (t.type === 'event') return `/e/${t.id}`;
  return `/notes/${t.id}`;
}
