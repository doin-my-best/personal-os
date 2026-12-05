import { type CompletionContext, type CompletionResult, autocompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, type Range, Transaction } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
  keymap,
  placeholder as placeholderText,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useIsMobile } from '../ui';
import { Icon, type IconName } from './Icon';

/* ---------- Live preview: format as you type, show markdown only on the line being edited ---------- */

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const s = document.createElement('span');
    s.className = 'cm-lp-bullet';
    s.textContent = '•';
    return s;
  }
}

class CheckboxWidget extends WidgetType {
  checked: boolean;
  constructor(checked: boolean) {
    super();
    this.checked = checked;
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked;
  }
  toDOM(view: EditorView) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-lp-check';
    box.checked = this.checked;
    box.setAttribute('aria-label', this.checked ? 'Uncheck' : 'Check off');
    box.addEventListener('mousedown', (e) => e.preventDefault());
    box.addEventListener('click', (e) => {
      e.preventDefault();
      const pos = view.posAtDOM(box);
      if (!/^\[[ xX]\]$/.test(view.state.sliceDoc(pos, pos + 3))) return;
      view.dispatch({ changes: { from: pos + 1, to: pos + 2, insert: this.checked ? ' ' : 'x' } });
    });
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

class RuleWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const s = document.createElement('span');
    s.className = 'cm-lp-rule';
    return s;
  }
}

const hidden = Decoration.replace({});
const WIKILINK = /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g;

function decorate(view: EditorView): DecorationSet {
  const { state } = view;
  const doc = state.doc;
  const active = new Set<number>();
  if (view.hasFocus) {
    for (const r of state.selection.ranges) {
      for (let n = doc.lineAt(r.from).number; n <= doc.lineAt(r.to).number; n++) active.add(n);
    }
  }
  const isActive = (pos: number) => active.has(doc.lineAt(pos).number);
  const cursorWithin = (from: number, to: number) => view.hasFocus && state.selection.ranges.some((r) => r.from < to && r.to > from);
  const lineAt = (pos: number) => doc.lineAt(pos).from;
  const out: Range<Decoration>[] = [];
  // Hide a mark plus the single space after it ("# ", "> ").
  const hideWithSpace = (from: number, to: number) => out.push(hidden.range(from, state.sliceDoc(to, to + 1) === ' ' ? to + 1 : to));

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        const name = node.name;
        const heading = /^ATXHeading(\d)$/.exec(name);
        if (heading) {
          out.push(Decoration.line({ class: `cm-lp-h cm-lp-h${heading[1]}` }).range(lineAt(node.from)));
          return;
        }
        if (name === 'HeaderMark') {
          if (node.node.parent?.name.startsWith('ATXHeading') && !isActive(node.from)) hideWithSpace(node.from, node.to);
          return;
        }
        if (name === 'EmphasisMark' || name === 'StrikethroughMark' || (name === 'CodeMark' && node.node.parent?.name === 'InlineCode')) {
          if (!isActive(node.from)) out.push(hidden.range(node.from, node.to));
          return;
        }
        if (name === 'FencedCode') {
          for (let p = node.from; p <= node.to; ) {
            const line = doc.lineAt(p);
            out.push(Decoration.line({ class: 'cm-lp-code' }).range(line.from));
            p = line.to + 1;
          }
          return false;
        }
        if (name === 'QuoteMark') {
          out.push(Decoration.line({ class: 'cm-lp-quote' }).range(lineAt(node.from)));
          if (!isActive(node.from)) hideWithSpace(node.from, node.to);
          return;
        }
        if (name === 'HorizontalRule') {
          if (!isActive(node.from)) out.push(Decoration.replace({ widget: new RuleWidget() }).range(node.from, node.to));
          return;
        }
        if (name === 'ListMark') {
          const item = node.node.parent;
          const task = item?.getChild('Task');
          if (isActive(node.from)) return;
          if (task) out.push(hidden.range(node.from, Math.min(node.to + 1, task.from)));
          else if (item?.parent?.name === 'BulletList') out.push(Decoration.replace({ widget: new BulletWidget() }).range(node.from, node.to));
          return;
        }
        if (name === 'TaskMarker') {
          const checked = /x/i.test(state.sliceDoc(node.from, node.to));
          if (!cursorWithin(node.from, node.to)) out.push(Decoration.replace({ widget: new CheckboxWidget(checked) }).range(node.from, node.to));
          if (checked) out.push(Decoration.line({ class: 'cm-lp-done' }).range(lineAt(node.from)));
          return;
        }
        if (name === 'Link') {
          const marks = node.node.getChildren('LinkMark');
          const url = node.node.getChild('URL');
          if (marks.length < 2) return false;
          const textFrom = marks[0].to;
          const textTo = marks[1].from;
          const href = url ? state.sliceDoc(url.from, url.to) : '';
          if (isActive(node.from)) {
            if (textTo > textFrom) out.push(Decoration.mark({ class: 'cm-lp-link' }).range(textFrom, textTo));
          } else {
            out.push(hidden.range(marks[0].from, marks[0].to));
            out.push(hidden.range(marks[1].from, node.to));
            if (textTo > textFrom) out.push(Decoration.mark({ class: 'cm-lp-link', attributes: href ? { 'data-href': href } : {} }).range(textFrom, textTo));
          }
          return false;
        }
        if (name === 'URL' && node.node.parent?.name !== 'Link') {
          const href = state.sliceDoc(node.from, node.to);
          out.push(Decoration.mark({ class: 'cm-lp-link', attributes: isActive(node.from) ? {} : { 'data-href': href } }).range(node.from, node.to));
          return;
        }
      },
    });

    // [[Links]] to tasks, people, and notes.
    const text = state.sliceDoc(from, to);
    for (const m of text.matchAll(WIKILINK)) {
      const start = from + m.index;
      const end = start + m[0].length;
      if (isActive(start)) {
        out.push(Decoration.mark({ class: 'cm-lp-wiki' }).range(start, end));
        continue;
      }
      const labelFrom = m[2] ? start + 2 + m[1].length + 1 : start + 2;
      const labelTo = end - 2;
      if (labelTo <= labelFrom) continue;
      out.push(hidden.range(start, labelFrom));
      out.push(Decoration.mark({ class: 'cm-lp-wiki', attributes: { 'data-href': `/go/${encodeURIComponent(m[1].trim())}` } }).range(labelFrom, labelTo));
      out.push(hidden.range(labelTo, end));
    }
  }
  return Decoration.set(out, true);
}

const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet || u.viewportChanged || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) {
        this.decorations = decorate(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

const highlight = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '600' },
  { tag: tags.strong, fontWeight: '650' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through', color: 'var(--text-3)' },
  { tag: tags.monospace, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '0.9em' },
  { tag: tags.link, color: 'var(--accent-ink)' },
  { tag: tags.url, color: 'var(--text-3)' },
  { tag: tags.quote, color: 'var(--text-2)' },
  { tag: tags.processingInstruction, color: 'var(--text-3)' },
  { tag: tags.contentSeparator, color: 'var(--text-3)' },
]);

/** Styles for CodeMirror's own popups, scoped so they win over its defaults. */
const editorTheme = EditorView.theme({
  '.cm-tooltip.cm-tooltip-autocomplete': {
    background: 'var(--surface)',
    border: '1px solid var(--line)',
    borderRadius: '10px',
    boxShadow: 'var(--shadow)',
    overflow: 'hidden',
    zIndex: '50',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': {
    fontFamily: 'Inter, system-ui, sans-serif',
    fontSize: '14px',
    maxHeight: '260px',
    minWidth: '220px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '7px 12px', color: 'var(--text)', lineHeight: '1.3' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': { background: 'var(--accent-soft)', color: 'var(--accent-ink)' },
  '.cm-completionDetail': { marginLeft: '8px', color: 'var(--text-3)', fontStyle: 'normal', fontSize: '12px' },
});

/* ---------- [[ link suggestions ---------- */

type Hit = { type: string; id: string; title: string; sub?: string };

async function linkSuggestions(ctx: CompletionContext): Promise<CompletionResult | null> {
  const m = ctx.matchBefore(/\[\[[^\]\n]*/);
  if (!m) return null;
  const q = m.text.slice(2).trim();
  if (!q) return null;
  const hits = await api<Hit[]>(`/api/search?q=${encodeURIComponent(q)}`).catch(() => [] as Hit[]);
  return {
    from: m.from + 2,
    filter: false,
    options: hits
      .filter((h) => h.type !== 'listItem')
      .map((h) => {
        // Numbered tasks link by A-number; everything else by name.
        const target = h.type === 'task' && /^A\d{6}\s/.test(h.title) ? h.title.split(' ')[0] : h.title;
        return {
          label: h.title,
          detail: h.type === 'task' ? 'task' : h.sub ? `${h.type} · ${h.sub}` : h.type,
          apply: (view: EditorView, _c: unknown, from: number, to: number) => {
            const close = view.state.sliceDoc(to, to + 2) === ']]' ? 2 : 0;
            view.dispatch({ changes: { from, to: to + close, insert: `${target}]]` }, selection: { anchor: from + target.length + 2 } });
          },
        };
      }),
  };
}

/* ---------- Toolbar ---------- */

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
    return { value: value.slice(0, start) + a + sel + b + value.slice(end), start: start + a.length, end: end + a.length };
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
  return lines.length === 1
    ? { value: next, start: lineStart + out.length, end: lineStart + out.length }
    : { value: next, start: lineStart, end: lineStart + out.length };
}

/** The smallest single edit that turns a into b, so undo and scrolling behave. */
function diff(a: string, b: string) {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return { from: s, to: a.length - e, insert: b.slice(s, b.length - e) };
}

function wrapWith(mark: string) {
  return (view: EditorView) => {
    const tool = TOOLS.find((t) => t.wrap?.[0] === mark)!;
    runTool(view, tool);
    return true;
  };
}

function runTool(view: EditorView, tool: Tool) {
  const { from, to } = view.state.selection.main;
  const before = view.state.doc.toString();
  const r = applyTool(before, from, to, tool);
  view.dispatch({ changes: diff(before, r.value), selection: EditorSelection.range(r.start, r.end) });
  view.focus();
}

/* ---------- The editor ---------- */

/**
 * Markdown that formats as you type, like Obsidian's live preview: symbols show only on the
 * line you're editing. Saves after a short pause and when you leave it.
 * [[Links]] point at tasks (by A-number or title), people, or notes; type [[ for suggestions.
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
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const nav = useNavigate();
  const navRef = useRef(nav);
  navRef.current = nav;
  const saveRef = useRef(onSave);
  saveRef.current = onSave;
  const last = useRef(value);
  const timer = useRef<number | undefined>(undefined);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const flush = () => {
      window.clearTimeout(timer.current);
      const v = viewRef.current;
      if (!v) return;
      const text = v.state.doc.toString();
      if (text !== last.current) {
        last.current = text;
        void saveRef.current(text);
      }
    };
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          keymap.of([
            { key: 'Mod-b', run: wrapWith('**') },
            { key: 'Mod-i', run: wrapWith('_') },
            { key: 'Tab', run: indentMore, shift: indentLess },
            { key: 'Escape', run: (v) => (v.contentDOM.blur(), true) },
            ...historyKeymap,
            ...defaultKeymap,
          ]),
          markdown({ base: markdownLanguage }),
          syntaxHighlighting(highlight),
          editorTheme,
          livePreview,
          EditorView.lineWrapping,
          placeholderText(placeholder),
          autocompletion({ override: [linkSuggestions], icons: false }),
          EditorView.contentAttributes.of({ 'aria-label': placeholder, autocapitalize: 'sentences', spellcheck: 'true' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) {
              window.clearTimeout(timer.current);
              timer.current = window.setTimeout(flush, 800);
            }
            if (u.focusChanged) {
              setFocused(u.view.hasFocus);
              if (!u.view.hasFocus) flush();
            }
          }),
          EditorView.domEventHandlers({
            mousedown: (e) => {
              const el = (e.target as HTMLElement).closest('[data-href]') as HTMLElement | null;
              if (!el || e.button !== 0) return false;
              e.preventDefault();
              const href = el.dataset.href!;
              if (href.startsWith('/')) navRef.current(href);
              else window.open(href, '_blank', 'noopener,noreferrer');
              return true;
            },
          }),
        ],
      }),
    });
    viewRef.current = view;
    if (startEditing) view.focus();
    return () => {
      flush();
      view.destroy();
      viewRef.current = null;
    };
    // The editor is created once; later value changes come through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Take in changes from elsewhere (another device, a jot) unless you're typing here.
  useEffect(() => {
    const v = viewRef.current;
    if (!v || value === last.current || v.hasFocus) return;
    last.current = value;
    v.dispatch({ changes: diff(v.state.doc.toString(), value), annotations: Transaction.addToHistory.of(false) });
  }, [value]);

  return (
    <div className={`live-editor${focused ? ' focused' : ''}`} style={{ '--editor-min': `${minHeight}px` } as React.CSSProperties}>
      <div ref={host} />
      {focused && <Toolbar onTool={(t) => viewRef.current && runTool(viewRef.current, t)} />}
    </div>
  );
}

/** Formatting buttons: under the text on desktop, just above the keyboard on a phone. */
function Toolbar({ onTool }: { onTool: (t: Tool) => void }) {
  const mobile = useIsMobile();
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !mobile) return;
    const on = () => setLift(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    on();
    vv.addEventListener('resize', on);
    vv.addEventListener('scroll', on);
    return () => {
      vv.removeEventListener('resize', on);
      vv.removeEventListener('scroll', on);
    };
  }, [mobile]);
  return (
    <div className={`md-toolbar${mobile ? ' docked' : ''}`} style={mobile ? { bottom: lift } : undefined} role="toolbar" aria-label="Formatting">
      {TOOLS.map((t) => (
        <button
          key={t.label}
          type="button"
          aria-label={t.label}
          title={t.label}
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onTool(t)}
        >
          {t.icon ? <Icon name={t.icon} size={16} /> : <span className={`tool-${t.text}`}>{t.text}</span>}
        </button>
      ))}
    </div>
  );
}
