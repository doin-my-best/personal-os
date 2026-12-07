import {
  type CompletionContext,
  type CompletionResult,
  autocompletion,
  completionStatus,
} from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  codeFolding,
  foldEffect,
  foldService,
  foldedRanges,
  unfoldEffect,
} from "@codemirror/language";
import {
  EditorState,
  Prec,
  type Range,
  RangeSet,
  StateEffect,
  StateField,
  Transaction,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
  keymap,
  placeholder as placeholderText,
} from "@codemirror/view";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { parseQuick } from "../../server/lib/quickadd";
import { addDays, api, newId, today, useAct } from "../api";
import { useAreas } from "../areas";
import {
  type CreateKind,
  createOptions,
  splitName,
} from "../lib/mentionCreate";
import { useUI } from "../ui";
import {
  TAB,
  branchEnd,
  depthOf,
  fromMarkdown,
  indentBranch,
  moveBranchDown,
  moveBranchUp,
  outdentBranch,
  toMarkdown,
} from "../lib/outline";
import { Icon, type IconName, iconElement } from "./Icon";

/*
 * A Workflowy-style outline editor. Every line is a bullet; leading tabs set the depth and are
 * drawn as indentation with guide lines. Branches collapse, indent, outdent, and move with their
 * children. Bold, italics, code, strikethrough, links, and [[links]] format as you type; their
 * symbols show only on the line being edited. Notes are saved as markdown nested lists.
 */

/* ---------- Reading a line ---------- */

const MARKER = /^\[([ xX])\](?: |$)/;

function lineParts(text: string) {
  const depth = depthOf(text);
  const m = MARKER.exec(text.slice(depth));
  return {
    depth,
    marker: m ? m[0].length : 0,
    checked: m ? m[1] !== " " : false,
    todo: !!m,
  };
}

function hasChildren(state: EditorState, lineNo: number) {
  if (lineNo >= state.doc.lines) return false;
  return (
    depthOf(state.doc.line(lineNo + 1).text) >
    depthOf(state.doc.line(lineNo).text)
  );
}

/** The folded ranges, keyed by where they start (the end of the collapsed bullet's line). */
function foldStarts(state: EditorState) {
  const starts = new Map<number, number>();
  foldedRanges(state).between(0, state.doc.length, (from, to) => {
    starts.set(from, to);
  });
  return starts;
}

/** A bullet's branch, for folding: from the end of its line to the end of its last descendant. */
const outlineFolds = foldService.of((state, lineStart) => {
  const line = state.doc.lineAt(lineStart);
  if (!hasChildren(state, line.number)) return null;
  const lines = state.doc.toString().split("\n");
  const last = branchEnd(lines, line.number - 1);
  return { from: line.to, to: state.doc.line(last + 1).to };
});

function foldRangeAt(state: EditorState, lineNo: number) {
  if (!hasChildren(state, lineNo)) return null;
  const line = state.doc.line(lineNo);
  const lines = state.doc.toString().split("\n");
  return {
    from: line.to,
    to: state.doc.line(branchEnd(lines, lineNo - 1) + 1).to,
  };
}

function toggleFoldAt(view: EditorView, lineNo: number) {
  const range = foldRangeAt(view.state, lineNo);
  if (!range) return false;
  const folded = foldStarts(view.state).has(range.from);
  view.dispatch({ effects: (folded ? unfoldEffect : foldEffect).of(range) });
  return true;
}

/* ---------- Widgets ---------- */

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
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "cm-ol-check";
    box.checked = this.checked;
    box.setAttribute(
      "aria-label",
      this.checked ? "Mark not done" : "Mark done",
    );
    box.addEventListener("mousedown", (e) => e.preventDefault());
    box.addEventListener("click", (e) => {
      e.preventDefault();
      const pos = view.posAtDOM(box);
      if (!/^\[[ xX]\]$/.test(view.state.sliceDoc(pos, pos + 3))) return;
      view.dispatch({
        changes: {
          from: pos + 1,
          to: pos + 2,
          insert: this.checked ? " " : "x",
        },
      });
    });
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

class ArrowWidget extends WidgetType {
  folded: boolean;
  constructor(folded: boolean) {
    super();
    this.folded = folded;
  }
  eq(other: ArrowWidget) {
    return other.folded === this.folded;
  }
  toDOM(view: EditorView) {
    const b = document.createElement("span");
    b.className = `cm-ol-arrow${this.folded ? " folded" : ""}`;
    b.setAttribute("role", "button");
    b.setAttribute("aria-label", this.folded ? "Expand" : "Collapse");
    b.innerHTML =
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';
    b.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleFoldAt(view, view.state.doc.lineAt(view.posAtDOM(b)).number);
    });
    return b;
  }
  ignoreEvent() {
    return true;
  }
}

/** Mentions show as a chip with the object's icon; the cursor treats one as a single character. */
const MENTION_ICON: Record<string, IconName> = {
  task: "tasks",
  person: "people",
  note: "notes",
  event: "calendar",
};

class MentionWidget extends WidgetType {
  type: string;
  id: string;
  label: string;
  constructor(type: string, id: string, label: string) {
    super();
    this.type = type;
    this.id = id;
    this.label = label;
  }
  eq(o: MentionWidget) {
    return o.type === this.type && o.id === this.id && o.label === this.label;
  }
  toDOM() {
    const s = document.createElement("span");
    s.className = "cm-ol-mention";
    s.dataset.href = `/go/${this.type}:${this.id}`;
    s.appendChild(iconElement(MENTION_ICON[this.type] ?? "link", 13));
    s.appendChild(document.createTextNode(this.label));
    return s;
  }
  ignoreEvent(e: Event) {
    return e.type !== "mousedown";
  }
}

/* ---------- Decorations ---------- */

const hidden = Decoration.replace({});

type Span = [number, number];
const overlaps = (taken: Span[], a: number, b: number) =>
  taken.some(([x, y]) => a < y && b > x);

/** Inline formatting inside one bullet's text (from..to in the document). */
function inline(
  out: Range<Decoration>[],
  text: string,
  from: number,
  active: boolean,
  atomic: Range<Decoration>[],
) {
  const taken: Span[] = [];
  const mark = (
    cls: string,
    a: number,
    b: number,
    attrs?: Record<string, string>,
  ) => {
    if (b > a)
      out.push(
        Decoration.mark({ class: cls, attributes: attrs }).range(
          from + a,
          from + b,
        ),
      );
  };
  const hide = (a: number, b: number) => {
    if (!active && b > a) out.push(hidden.range(from + a, from + b));
  };
  const each = (re: RegExp, fn: (m: RegExpExecArray) => void) => {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (overlaps(taken, m.index, m.index + m[0].length)) continue;
      fn(m);
    }
  };

  each(/`([^`]+)`/g, (m) => {
    const a = m.index;
    const b = a + m[0].length;
    taken.push([a, b]);
    hide(a, a + 1);
    mark("cm-ol-code", a + 1, b - 1);
    hide(b - 1, b);
  });
  each(
    /\[\[(task|note|person|event):([0-9a-f-]{36})\|([^\]\n]+)\]\]/gi,
    (m) => {
      const a = m.index;
      const b = a + m[0].length;
      taken.push([a, b]);
      const r = Decoration.replace({
        widget: new MentionWidget(m[1].toLowerCase(), m[2].toLowerCase(), m[3]),
      }).range(from + a, from + b);
      out.push(r);
      atomic.push(r);
    },
  );
  each(/\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g, (m) => {
    const a = m.index;
    const b = a + m[0].length;
    taken.push([a, b]);
    const labelFrom = m[2] ? a + 2 + m[1].length + 1 : a + 2;
    if (active) mark("cm-ol-wiki", a, b);
    else {
      hide(a, labelFrom);
      mark("cm-ol-wiki", labelFrom, b - 2, {
        "data-href": `/go/${encodeURIComponent(m[1].trim())}`,
      });
      hide(b - 2, b);
    }
  });
  each(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (m) => {
    const a = m.index;
    const b = a + m[0].length;
    taken.push([a, b]);
    const textEnd = a + 1 + m[1].length;
    if (active) mark("cm-ol-link", a + 1, textEnd);
    else {
      hide(a, a + 1);
      mark("cm-ol-link", a + 1, textEnd, { "data-href": m[2] });
      hide(textEnd, b);
    }
  });
  each(/https?:\/\/[^\s<>)\]]+/g, (m) => {
    taken.push([m.index, m.index + m[0].length]);
    mark(
      "cm-ol-link",
      m.index,
      m.index + m[0].length,
      active ? undefined : { "data-href": m[0] },
    );
  });
  const pair = (re: RegExp, size: number, cls: string) =>
    each(re, (m) => {
      const a = m.index + (m[1]?.length ?? 0);
      const b = m.index + m[0].length;
      hide(a, a + size);
      mark(cls, a + size, b - size);
      if (active) {
        mark("cm-ol-mark", a, a + size);
        mark("cm-ol-mark", b - size, b);
      }
      hide(b - size, b);
    });
  pair(/()\*\*(?=\S)(.+?)\*\*/g, 2, "cm-ol-b");
  pair(/()~~(?=\S)(.+?)~~/g, 2, "cm-ol-s");
  pair(/(^|[^*\w])\*(?=[^\s*])([^*]+?)\*(?![*\w])/g, 1, "cm-ol-i");
  pair(/(^|[^_\w])_(?=\S)([^_]+?)_(?!\w)/g, 1, "cm-ol-i");
}

function decorate(view: EditorView) {
  const { state } = view;
  const doc = state.doc;
  const out: Range<Decoration>[] = [];
  const atomic: Range<Decoration>[] = [];
  const active = new Set<number>();
  if (view.hasFocus)
    for (const r of state.selection.ranges)
      for (let n = doc.lineAt(r.from).number; n <= doc.lineAt(r.to).number; n++)
        active.add(n);
  const folds = foldStarts(state);

  // An empty note has no visible ranges yet, but its first line should still show a bullet beside the placeholder.
  const ranges = view.visibleRanges.length
    ? view.visibleRanges
    : [{ from: 0, to: 0 }];
  for (const { from, to } of ranges) {
    for (let pos = from; pos <= to;) {
      const line = doc.lineAt(pos);
      const { depth, marker, checked, todo } = lineParts(line.text);
      const parent = hasChildren(state, line.number);
      const folded = parent && folds.has(line.to);
      const cls = [
        "cm-ol",
        parent && "parent",
        folded && "folded",
        todo && "todo",
        checked && "done",
      ]
        .filter(Boolean)
        .join(" ");
      out.push(
        Decoration.line({
          class: cls,
          attributes: { style: `--d:${depth}` },
        }).range(line.from),
      );
      if (parent)
        out.push(
          Decoration.widget({
            widget: new ArrowWidget(folded),
            side: -1,
          }).range(line.from),
        );
      if (depth) {
        const r = hidden.range(line.from, line.from + depth);
        out.push(r);
        atomic.push(r);
      }
      const textFrom = line.from + depth + marker;
      if (marker) {
        const cursorIn =
          view.hasFocus &&
          state.selection.ranges.some(
            (r) => r.from > line.from + depth && r.from < textFrom,
          );
        if (!cursorIn) {
          const r = Decoration.replace({
            widget: new CheckboxWidget(checked),
          }).range(line.from + depth, textFrom);
          out.push(r);
          atomic.push(r);
        }
      }
      if (checked && line.to > textFrom)
        out.push(
          Decoration.mark({ class: "cm-ol-donetext" }).range(textFrom, line.to),
        );
      inline(
        out,
        line.text.slice(depth + marker),
        textFrom,
        active.has(line.number),
        atomic,
      );
      pos = line.to + 1;
    }
  }
  return {
    decorations: Decoration.set(out, true),
    atomic: RangeSet.of(atomic, true),
  };
}

const outlineView = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    atomic: RangeSet<Decoration>;
    constructor(view: EditorView) {
      ({ decorations: this.decorations, atomic: this.atomic } = decorate(view));
    }
    update(u: ViewUpdate) {
      const foldsChanged = u.transactions.some((t) =>
        t.effects.some((e) => e.is(foldEffect) || e.is(unfoldEffect)),
      );
      if (
        u.docChanged ||
        u.selectionSet ||
        u.viewportChanged ||
        u.focusChanged ||
        foldsChanged
      ) {
        ({ decorations: this.decorations, atomic: this.atomic } = decorate(
          u.view,
        ));
      }
    }
  },
  {
    decorations: (v) => v.decorations,
    provide: (plugin) =>
      EditorView.atomicRanges.of(
        (view) => view.plugin(plugin)?.atomic ?? RangeSet.empty,
      ),
  },
);

/* ---------- Commands ---------- */

const docLines = (state: EditorState) => state.doc.toString().split("\n");

/** The smallest single edit that turns a into b, so undo, folds, and scrolling behave. */
function diff(a: string, b: string) {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (
    e < a.length - s &&
    e < b.length - s &&
    a[a.length - 1 - e] === b[b.length - 1 - e]
  )
    e++;
  return { from: s, to: a.length - e, insert: b.slice(s, b.length - e) };
}

/** Rewrite the outline, keep the cursor on the same bullet and column, and keep collapsed branches collapsed. */
function rewrite(view: EditorView, next: string[], at: number, col: number) {
  const { state } = view;
  const before = state.doc.toString();
  const folded = new Set<string>();
  for (const from of foldStarts(state).keys())
    folded.add(
      state.doc.lineAt(from).text.slice(depthOf(state.doc.lineAt(from).text)),
    );
  let start = 0;
  for (let k = 0; k < at; k++) start += next[k].length + 1;
  const d = depthOf(next[at]);
  const anchor = start + d + Math.min(col, next[at].length - d);
  view.dispatch({
    changes: diff(before, next.join("\n")),
    selection: { anchor },
    scrollIntoView: true,
    userEvent: "input.outline",
  });
  const effects: StateEffect<unknown>[] = [];
  for (let n = 1; n <= view.state.doc.lines; n++) {
    const line = view.state.doc.line(n);
    if (!folded.has(line.text.slice(depthOf(line.text)))) continue;
    const range = foldRangeAt(view.state, n);
    if (range && !foldStarts(view.state).has(range.from))
      effects.push(foldEffect.of(range));
  }
  if (effects.length) view.dispatch({ effects });
}

type BranchOp = (
  lines: string[],
  i: number,
) => { lines: string[]; at: number } | null;

function branchCommand(op: BranchOp) {
  return (view: EditorView) => {
    const { state } = view;
    const sel = state.selection.main;
    const first = state.doc.lineAt(sel.from);
    const last = state.doc.lineAt(sel.to);
    const lines = docLines(state);
    const col =
      sel.head -
      state.doc.lineAt(sel.head).from -
      depthOf(state.doc.lineAt(sel.head).text);
    // Several lines selected: indent or outdent them all together.
    if (
      first.number !== last.number &&
      (op === indentBranch || op === outdentBranch)
    ) {
      const a = first.number - 1;
      const b = branchEnd(lines, last.number - 1);
      const by = op === indentBranch ? 1 : -1;
      if (by > 0 && (a === 0 || depthOf(lines[a - 1]) < depthOf(lines[a])))
        return true;
      if (by < 0 && lines.slice(a, b + 1).some((l) => depthOf(l) === 0))
        return true;
      const next = lines.map((l, k) =>
        k < a || k > b ? l : by > 0 ? TAB + l : l.slice(1),
      );
      rewrite(view, next, state.doc.lineAt(sel.head).number - 1, col);
      return true;
    }
    const r = op(lines, state.doc.lineAt(sel.head).number - 1);
    if (r) rewrite(view, r.lines, r.at, col);
    return true;
  };
}

const indent = branchCommand(indentBranch);
const outdent = branchCommand(outdentBranch);
const moveUp = branchCommand(moveBranchUp);
const moveDown = branchCommand(moveBranchDown);

function foldCommand(fold: boolean | "toggle") {
  return (view: EditorView) => {
    const n = view.state.doc.lineAt(view.state.selection.main.head).number;
    const range = foldRangeAt(view.state, n);
    if (!range) return true;
    const isFolded = foldStarts(view.state).has(range.from);
    const want = fold === "toggle" ? !isFolded : fold;
    if (want !== isFolded)
      view.dispatch({ effects: (want ? foldEffect : unfoldEffect).of(range) });
    return true;
  };
}

/** Swap the start of the current bullet's text: to-do on/off, or done on/off. */
function markerCommand(kind: "todo" | "done") {
  return (view: EditorView) => {
    const { state } = view;
    const changes = [];
    const seen = new Set<number>();
    for (const r of state.selection.ranges) {
      for (
        let n = state.doc.lineAt(r.from).number;
        n <= state.doc.lineAt(r.to).number;
        n++
      ) {
        if (seen.has(n)) continue;
        seen.add(n);
        const line = state.doc.line(n);
        const { depth, marker, checked } = lineParts(line.text);
        const at = line.from + depth;
        const insert =
          kind === "todo" ? (marker ? "" : "[ ] ") : checked ? "" : "[x] ";
        changes.push({ from: at, to: at + marker, insert });
      }
    }
    view.dispatch({ changes, userEvent: "input.outline" });
    return true;
  };
}

function wrapCommand(a: string, b = a) {
  return (view: EditorView) => {
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: [
        { from, insert: a },
        { from: to, insert: b },
      ],
      selection: { anchor: from + a.length, head: to + a.length },
    });
    return true;
  };
}

/** Enter: a new bullet at the same depth; at the end of an open parent, its first child; on an empty bullet, outdent. */
function enter(view: EditorView) {
  const { state } = view;
  if (completionStatus(state) === "active") return false;
  const sel = state.selection.main;
  if (!sel.empty) return false;
  const line = state.doc.lineAt(sel.head);
  const { depth, marker } = lineParts(line.text);
  const textStart = line.from + depth + marker;
  const body = line.text.slice(depth + marker);
  const parent = hasChildren(state, line.number);
  if (!body && !parent && depth > 0) return outdent(view);
  if (!body && !parent && marker) {
    view.dispatch({
      changes: { from: line.from + depth, to: textStart },
      userEvent: "delete",
    });
    return true;
  }
  const carry = marker ? "[ ] " : "";
  const put = (at: number, text: string, cursor: number) =>
    view.dispatch({
      changes: { from: at, insert: text },
      selection: { anchor: cursor },
      scrollIntoView: true,
      userEvent: "input",
    });
  if (sel.head === line.to) {
    const range = foldRangeAt(state, line.number);
    if (range && foldStarts(state).has(range.from)) {
      const text = `\n${TAB.repeat(depth)}${carry}`;
      put(range.to, text, range.to + text.length);
    } else {
      const text = `\n${TAB.repeat(parent ? depth + 1 : depth)}${carry}`;
      put(line.to, text, line.to + text.length);
    }
    return true;
  }
  if (sel.head <= textStart) {
    // At the start: a new empty bullet above; the text stays put.
    const text = `${TAB.repeat(depth)}${carry}\n`;
    put(line.from, text, sel.head + text.length);
    return true;
  }
  const text = `\n${TAB.repeat(depth)}${carry}`;
  put(sel.head, text, sel.head + text.length);
  return true;
}

/** Backspace at the start of a bullet: drop a to-do box, else merge into the bullet above (or remove an empty one). */
function backspace(view: EditorView) {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty) return false;
  const line = state.doc.lineAt(sel.head);
  const { depth, marker } = lineParts(line.text);
  const textStart = line.from + depth;
  if (marker && sel.head === textStart + marker) {
    view.dispatch({
      changes: { from: textStart, to: textStart + marker },
      userEvent: "delete",
    });
    return true;
  }
  if (sel.head !== textStart) return false;
  if (line.number === 1) {
    if (depth > 0) return outdent(view);
    // An empty first bullet with more below: remove it, so stray empty bullets can always be cleared.
    if (!line.text && state.doc.lines > 1 && !hasChildren(state, 1)) {
      view.dispatch({
        changes: { from: 0, to: line.to + 1 },
        selection: { anchor: 0 },
        userEvent: "delete",
      });
    }
    return true;
  }
  const prev = state.doc.line(line.number - 1);
  // Never merge into a collapsed branch's hidden lines: open it instead.
  for (const [from, to] of foldStarts(state)) {
    if (prev.from > from && prev.to <= to) {
      view.dispatch({ effects: unfoldEffect.of({ from, to }) });
      return true;
    }
  }
  const empty = line.text.length === depth && !hasChildren(state, line.number);
  view.dispatch({
    changes: empty
      ? { from: prev.to, to: line.to }
      : { from: prev.to, to: textStart },
    selection: { anchor: prev.to },
    userEvent: "delete",
  });
  return true;
}

/** Delete at the end of a bullet: pull the next bullet's text up into this one. */
function forwardDelete(view: EditorView) {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty) return false;
  const line = state.doc.lineAt(sel.head);
  if (sel.head !== line.to || line.number === state.doc.lines) return false;
  const range = foldRangeAt(state, line.number);
  if (range && foldStarts(state).has(range.from)) {
    view.dispatch({ effects: unfoldEffect.of(range) });
    return true;
  }
  const next = state.doc.line(line.number + 1);
  view.dispatch({
    changes: { from: line.to, to: next.from + depthOf(next.text) },
    userEvent: "delete",
  });
  return true;
}

const outlineKeymap = Prec.high(
  keymap.of([
    { key: "Enter", run: enter },
    { key: "Backspace", run: backspace },
    { key: "Delete", run: forwardDelete },
    { key: "Tab", run: indent, shift: outdent },
    { key: "Mod-Shift-ArrowUp", run: moveUp },
    { key: "Mod-Shift-ArrowDown", run: moveDown },
    { key: "Alt-Shift-ArrowUp", run: moveUp },
    { key: "Alt-Shift-ArrowDown", run: moveDown },
    { key: "Mod-ArrowUp", run: foldCommand(true) },
    { key: "Mod-ArrowDown", run: foldCommand(false) },
    { key: "Mod-.", run: foldCommand("toggle") },
    { key: "Mod-Enter", run: markerCommand("done") },
    { key: "Mod-b", run: wrapCommand("**") },
    { key: "Mod-i", run: wrapCommand("_") },
    { key: "Escape", run: (v) => (v.contentDOM.blur(), true) },
  ]),
);

/* ---------- Copy and paste as markdown lists ---------- */

const pasteFilter = EditorView.clipboardInputFilter.of((text, state) => {
  if (!text.includes("\n")) return text;
  const outline = fromMarkdown(text);
  if (!outline) return text;
  const base = depthOf(state.doc.lineAt(state.selection.main.from).text);
  return outline
    .split("\n")
    .map((l, i) => (i === 0 ? l.slice(depthOf(l)) : TAB.repeat(base) + l))
    .join("\n");
});

const copyFilter = EditorView.clipboardOutputFilter.of((text, state) => {
  if (!text.includes("\n")) return text;
  const lines = text.split("\n");
  lines[0] =
    TAB.repeat(depthOf(state.doc.lineAt(state.selection.main.from).text)) +
    lines[0].slice(depthOf(lines[0]));
  const min = Math.min(...lines.filter((l) => l.trim()).map(depthOf));
  return lines
    .map((l) => {
      const d = depthOf(l);
      return `${"  ".repeat(Math.max(0, d - min))}- ${l.slice(d)}`;
    })
    .join("\n");
});

/* ---------- Collapsed branches, remembered across devices ---------- */

/** Each collapsed bullet is remembered by its text and its ancestors' text. */
function foldPaths(state: EditorState) {
  const lines = docLines(state);
  const paths: string[] = [];
  for (const from of foldStarts(state).keys()) {
    const i = state.doc.lineAt(from).number - 1;
    const chain = [lines[i].slice(depthOf(lines[i]))];
    let d = depthOf(lines[i]);
    for (let k = i - 1; k >= 0 && d > 0; k--) {
      if (depthOf(lines[k]) < d) {
        chain.unshift(lines[k].slice(depthOf(lines[k])));
        d = depthOf(lines[k]);
      }
    }
    paths.push(chain.join("\u001f"));
  }
  return paths;
}

function applyFoldPaths(view: EditorView, paths: string[]) {
  if (!paths.length) return;
  const want = new Set(paths);
  const lines = docLines(view.state);
  const chain: string[] = [];
  const effects: StateEffect<unknown>[] = [];
  const open = foldStarts(view.state);
  lines.forEach((l, i) => {
    const d = depthOf(l);
    chain.length = d;
    chain[d] = l.slice(d);
    if (!want.has(chain.join("\u001f"))) return;
    const range = foldRangeAt(view.state, i + 1);
    if (range && !open.has(range.from)) effects.push(foldEffect.of(range));
  });
  if (effects.length) view.dispatch({ effects });
}

/* ---------- [[ link suggestions ---------- */

type Hit = { type: string; id: string; title: string; sub?: string };

async function linkSuggestions(
  ctx: CompletionContext,
): Promise<CompletionResult | null> {
  const m = ctx.matchBefore(/\[\[[^\]\n]*/);
  if (!m) return null;
  const q = m.text.slice(2).trim();
  if (!q) return null;
  const hits = await api<Hit[]>(`/api/search?q=${encodeURIComponent(q)}`).catch(
    () => [] as Hit[],
  );
  return {
    from: m.from + 2,
    filter: false,
    options: hits
      .filter((h) => h.type !== "listItem")
      .map((h) => {
        const target = h.title;
        return {
          label: h.title,
          detail:
            h.type === "task"
              ? "task"
              : h.sub
                ? `${h.type} · ${h.sub}`
                : h.type,
          apply: (view: EditorView, _c: unknown, from: number, to: number) => {
            const close = view.state.sliceDoc(to, to + 2) === "]]" ? 2 : 0;
            view.dispatch({
              changes: { from, to: to + close, insert: `${target}]]` },
              selection: { anchor: from + target.length + 2 },
            });
          },
        };
      }),
  };
}

/* ---------- @ mentions ---------- */

type MentionHit = {
  type: "task" | "note" | "person" | "event";
  kind: string;
  id: string;
  label: string;
  sub: string;
};
const KIND_ICON: Record<string, IconName> = {
  task: "tasks",
  person: "people",
  event: "calendar",
  meeting: "calendar",
  daily: "today",
  note: "notes",
};

/** Asking the editor's component to make something new from "@", where it can show a picker and save it. */
type CreateRequest = {
  kind: CreateKind;
  text: string;
  from: number;
  to: number;
};
const creators = new WeakMap<EditorView, (r: CreateRequest) => void>();
const CREATE_DETAIL: Record<CreateKind, string> = {
  person: "pick an area",
  task: "pick an area",
  event: "new",
  note: "new",
};

/**
 * "@" offers what you touched recently; typing narrows it; a type word ("@person", "@meeting") filters. When
 * what you typed isn't something yet, the menu ends with ways to make it.
 */
async function mentionSuggestions(
  ctx: CompletionContext,
): Promise<CompletionResult | null> {
  const m = ctx.matchBefore(/@[^@\n[\]]{0,40}$/);
  if (!m) return null;
  const before = m.from > 0 ? ctx.state.sliceDoc(m.from - 1, m.from) : "";
  if (before && !/[\s(\t]/.test(before)) return null; // an email address, not a mention
  const q = m.text.slice(1);
  if (/\s{2}|^\s/.test(q)) return null;
  const hits = await api<MentionHit[]>(
    `/api/mentions?q=${encodeURIComponent(q)}`,
  ).catch(() => [] as MentionHit[]);
  const makes = createOptions(q, hits);
  if (!hits.length && !makes.length) return null;
  return {
    from: m.from,
    filter: false,
    options: [
      ...hits.map((h) => ({
        label: h.label,
        detail: h.sub,
        kindIcon: KIND_ICON[h.kind] ?? "link",
        apply: (view: EditorView, _c: unknown, from: number, to: number) =>
          insertMention(view, from, to, h.type, h.id, h.label),
      })),
      ...makes.map((o) => ({
        label: o.label,
        detail: CREATE_DETAIL[o.kind],
        kindIcon: "plus" as IconName,
        apply: (view: EditorView, _c: unknown, from: number, to: number) =>
          creators.get(view)?.({ kind: o.kind, text: o.text, from, to }),
      })),
    ],
  };
}

/** Swap "@what you typed" for the mention itself. */
function insertMention(
  view: EditorView,
  from: number,
  to: number,
  type: string,
  id: string,
  label: string,
) {
  const text = `[[${type}:${id}|${label.replace(/[\]|]/g, "")}]] `;
  view.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor: from + text.length },
  });
}

/** CodeMirror's own popups, scoped so these styles win over its defaults. */
const editorTheme = EditorView.theme({
  ".cm-tooltip.cm-tooltip-autocomplete": {
    background: "var(--surface)",
    border: "1px solid var(--line)",
    borderRadius: "10px",
    boxShadow: "var(--shadow)",
    overflow: "hidden",
    zIndex: "50",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": {
    fontFamily: "Inter, system-ui, sans-serif",
    fontSize: "14px",
    maxHeight: "260px",
    minWidth: "220px",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    background: "var(--accent-soft)",
    color: "var(--accent-ink)",
  },
  ".cm-completionDetail": {
    marginLeft: "8px",
    color: "var(--text-3)",
    fontStyle: "normal",
    fontSize: "12px",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "7px 12px",
    color: "var(--text)",
    lineHeight: "1.3",
  },
  ".cm-mention-icon": {
    display: "inline-flex",
    color: "var(--text-3)",
    flex: "none",
    order: "-1",
  },
  ".cm-completionLabel": {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    minWidth: "0",
  },
});

/* ---------- The editor ---------- */

type Tool = {
  label: string;
  icon?: IconName;
  text?: string;
  iconClass?: string;
  run: (v: EditorView) => boolean;
};
const TOOLS: Tool[] = [
  { label: "Outdent", icon: "outdent", run: outdent },
  { label: "Indent", icon: "indent", run: indent },
  { label: "Move up", icon: "arrowUp", run: moveUp },
  { label: "Move down", icon: "arrowDown", run: moveDown },
  {
    label: "Collapse or expand",
    icon: "chevron",
    iconClass: "rot",
    run: foldCommand("toggle"),
  },
  { label: "To-do", icon: "checklist", run: markerCommand("todo") },
  { label: "Mark done", icon: "check", run: markerCommand("done") },
  { label: "Bold", text: "B", run: wrapCommand("**") },
  {
    label: "Link to a task, person, or note",
    icon: "link",
    run: wrapCommand("[[", "]]"),
  },
];

/* ---------- On touch: a line pill ---------- */

/*
 * On a phone the outline controls live inside the note itself, so they scroll with the text and never
 * depend on where the keyboard (or iOS's own input bar) happens to be. A small pill of buttons sits
 * right under the line you're on.
 */

const setFocus = StateEffect.define<boolean>();
const hasFocusField = StateField.define<boolean>({
  create: () => false,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setFocus)) v = e.value;
    return v;
  },
});

class PillWidget extends WidgetType {
  constructor(
    readonly line: number,
    readonly depth: number,
  ) {
    super();
  }
  eq(other: PillWidget) {
    return other.line === this.line && other.depth === this.depth;
  }
  toDOM(view: EditorView) {
    const bar = document.createElement("div");
    bar.className = "cm-ol-pill";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Outline");
    bar.style.setProperty(
      "--pill-indent",
      `${Math.min(this.depth * 22 + 18, 120)}px`,
    );
    for (const t of TOOLS) {
      const b = document.createElement("button");
      b.type = "button";
      b.title = t.label;
      b.setAttribute("aria-label", t.label);
      if (t.icon) {
        const icon = iconElement(t.icon, 17);
        if (t.iconClass) icon.classList.add(t.iconClass);
        b.appendChild(icon);
      } else {
        const span = document.createElement("span");
        span.className = `tool-${t.text}`;
        span.textContent = t.text ?? "";
        b.appendChild(span);
      }
      // Keep the caret (and the keyboard) where it is while tapping.
      b.addEventListener("pointerdown", (e) => e.preventDefault());
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", (e) => {
        e.preventDefault();
        t.run(view);
        view.focus();
      });
      bar.appendChild(b);
    }
    return bar;
  }
  ignoreEvent() {
    return true;
  }
}

function pillDecorations(state: EditorState): DecorationSet {
  if (!state.field(hasFocusField)) return Decoration.none;
  const line = state.doc.lineAt(state.selection.main.head);
  // Under the line, or under its collapsed branch when it's folded.
  let at = line.to;
  foldedRanges(state).between(line.to, line.to, (from, to) => {
    if (from === line.to) at = to;
  });
  const widget = new PillWidget(line.number, depthOf(line.text));
  return Decoration.set([
    Decoration.widget({ widget, block: true, side: 1 }).range(at),
  ]);
}

const pillField = StateField.define<DecorationSet>({
  create: (state) => pillDecorations(state),
  update: (_, tr) => pillDecorations(tr.state),
  provide: (f) => EditorView.decorations.from(f),
});

/** Everything the touch editing needs, for phones and tablets. */
const touchEditing = [
  hasFocusField,
  pillField,
  EditorView.focusChangeEffect.of((_, focusing) => setFocus.of(focusing)),
];

const isTouch = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(pointer: coarse)").matches;

/**
 * The note editor used everywhere: a Workflowy-style outline. Saves (as markdown) after a short
 * pause and when you leave it. `foldKey` names the note so collapsed branches are remembered.
 */
export function NoteEditor({
  value,
  onSave,
  foldKey,
  placeholder = "Write something",
  startEditing = false,
  minHeight = 160,
  area = null,
}: {
  value: string;
  onSave: (body: string) => Promise<unknown> | void;
  foldKey?: string;
  placeholder?: string;
  startEditing?: boolean;
  minHeight?: number;
  /** The note's own area: what "@" picks first when it makes a person or task here. */
  area?: string | null;
}) {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const nav = useNavigate();
  const navRef = useRef(nav);
  navRef.current = nav;
  const saveRef = useRef(onSave);
  saveRef.current = onSave;
  const lastValue = useRef(value);
  const lastDoc = useRef(fromMarkdown(value));
  const paths = useRef<string[]>([]);
  const timer = useRef<number | undefined>(undefined);
  const foldTimer = useRef<number | undefined>(undefined);
  const [focused, setFocused] = useState(false);
  const [touch] = useState(isTouch);
  // Making something new from "@": what's being made, and (for people, tasks, and undated events) the choice to make.
  const [making, setMaking] = useState<
    | (CreateRequest & { at: { left: number; top: number; bottom: number } })
    | null
  >(null);
  const act = useAct();
  const areas = useAreas();
  const ui = useUI();
  const live = useRef({ act, areas, area, ui });
  live.current = { act, areas, area, ui };

  /** Save it in the background and put its mention where "@" was. */
  const make = (
    r: CreateRequest,
    choice: { area?: string | null; date?: string } = {},
  ) => {
    const v = viewRef.current;
    const { act, areas, ui } = live.current;
    if (!v) return;
    const id = newId();
    const fail = (e: unknown) =>
      ui.toast(
        (e as Error).message || "That didn’t save. Try again in a moment.",
      );
    if (r.kind === "note") {
      void act({
        path: "/api/notes",
        body: { id, kind: "note", title: r.text },
      }).catch(fail);
      insertMention(v, r.from, r.to, "note", id, r.text);
    } else if (r.kind === "task") {
      void act({
        path: "/api/tasks",
        body: { id, title: r.text, area: choice.area ?? null },
      }).catch(fail);
      insertMention(v, r.from, r.to, "task", id, r.text);
    } else if (r.kind === "person") {
      const { firstName, lastName } = splitName(r.text);
      const name = [firstName, lastName].filter(Boolean).join(" ");
      void act({
        path: "/api/people",
        body: { id, name, firstName, lastName, area: choice.area ?? null },
      }).catch(fail);
      insertMention(v, r.from, r.to, "person", id, name);
    } else {
      const q = parseQuick(r.text, {
        today: today(),
        areas: areas.areas.map((a) => ({ id: a.id, name: a.name })),
        people: [],
      });
      const title = q.title || r.text;
      void act({
        path: "/api/events",
        body: {
          id,
          title,
          date: choice.date ?? q.date,
          startTime: q.startTime,
          endTime: q.endTime,
          area: q.area,
          personIds: [],
        },
      }).catch(fail);
      insertMention(v, r.from, r.to, "event", id, title);
    }
    if (choice.area) rememberArea(choice.area);
    setMaking(null);
    v.focus();
  };
  const makeRef = useRef(make);
  makeRef.current = make;

  useEffect(() => {
    let alive = true;
    const flush = () => {
      window.clearTimeout(timer.current);
      const v = viewRef.current;
      if (!v) return;
      const doc = v.state.doc.toString();
      if (doc === lastDoc.current) return;
      lastDoc.current = doc;
      lastValue.current = toMarkdown(doc);
      void saveRef.current(lastValue.current);
    };
    const saveFolds = () => {
      window.clearTimeout(foldTimer.current);
      const v = viewRef.current;
      if (!v || !foldKey) return;
      const next = foldPaths(v.state);
      if (next.join("\n") === paths.current.join("\n")) return;
      paths.current = next;
      void api(`/api/folds/${foldKey}`, {
        method: "PUT",
        body: { paths: next },
      }).catch(() => {});
    };
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: lastDoc.current,
        extensions: [
          history(),
          autocompletion({
            override: [mentionSuggestions, linkSuggestions],
            icons: false,
            addToOptions: [
              {
                position: 20,
                render: (c) => {
                  const icon = (c as { kindIcon?: IconName }).kindIcon;
                  if (!icon) return null;
                  const s = document.createElement("span");
                  s.className = "cm-mention-icon";
                  s.appendChild(iconElement(icon, 15));
                  return s;
                },
              },
            ],
          }),
          outlineKeymap,
          keymap.of([...historyKeymap, ...defaultKeymap]),
          outlineFolds,
          codeFolding({
            placeholderDOM: () => {
              const s = document.createElement("span");
              s.className = "cm-ol-foldmark";
              return s;
            },
          }),
          outlineView,
          editorTheme,
          EditorState.tabSize.of(4),
          EditorView.lineWrapping,
          touch ? touchEditing : [],
          placeholderText(placeholder),
          pasteFilter,
          copyFilter,
          EditorView.contentAttributes.of({
            "aria-label": placeholder,
            autocapitalize: "sentences",
            spellcheck: "true",
          }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) {
              setMaking(null);
              window.clearTimeout(timer.current);
              timer.current = window.setTimeout(flush, 800);
            }
            const foldsChanged = u.transactions.some((t) =>
              t.effects.some((e) => e.is(foldEffect) || e.is(unfoldEffect)),
            );
            if (foldsChanged || (u.docChanged && paths.current.length)) {
              window.clearTimeout(foldTimer.current);
              foldTimer.current = window.setTimeout(saveFolds, 600);
            }
            if (u.focusChanged) {
              setFocused(u.view.hasFocus);
              if (!u.view.hasFocus) flush();
            }
          }),
          EditorView.domEventHandlers({
            // iOS often sends no Backspace key event for the soft keyboard, and at the start of an empty
            // line it may delete nothing at all. Handle that delete ourselves so outline rules apply.
            beforeinput: (e, view) => {
              if (
                e.inputType !== "deleteContentBackward" ||
                !view.state.selection.main.empty
              )
                return false;
              if (!backspace(view)) return false;
              e.preventDefault();
              return true;
            },
            mousedown: (e) => {
              const el = (e.target as HTMLElement).closest(
                "[data-href]",
              ) as HTMLElement | null;
              if (!el || e.button !== 0) return false;
              e.preventDefault();
              const href = el.dataset.href!;
              if (href.startsWith("/")) navRef.current(href);
              else window.open(href, "_blank", "noopener,noreferrer");
              return true;
            },
          }),
        ],
      }),
    });
    viewRef.current = view;
    // "@" asks here to make something new: notes, and events with a date, are made at once; the rest ask first.
    creators.set(view, (r) => {
      if (r.kind === "note") return makeRef.current(r);
      if (r.kind === "event") {
        const { areas } = live.current;
        const q = parseQuick(r.text, {
          today: today(),
          areas: areas.areas.map((a) => ({ id: a.id, name: a.name })),
          people: [],
        });
        if (q.found.date) return makeRef.current(r);
      }
      const c = view.coordsAtPos(r.from);
      setMaking({
        ...r,
        at: {
          left: c?.left ?? 16,
          top: c?.top ?? 120,
          bottom: c?.bottom ?? 140,
        },
      });
    });
    if (foldKey) {
      void api<{ paths: string[] }>(`/api/folds/${foldKey}`)
        .then((r) => {
          if (!alive || !viewRef.current) return;
          paths.current = r.paths;
          applyFoldPaths(viewRef.current, r.paths);
        })
        .catch(() => {});
    }
    if (startEditing) view.focus();
    return () => {
      alive = false;
      flush();
      saveFolds();
      view.destroy();
      viewRef.current = null;
    };
    // The editor is created once per note; later value changes come through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Take in changes from elsewhere (another device, a jot) unless you're typing here.
  useEffect(() => {
    const v = viewRef.current;
    if (!v || value === lastValue.current || v.hasFocus) return;
    const doc = fromMarkdown(value);
    lastValue.current = value;
    lastDoc.current = doc;
    if (doc === v.state.doc.toString()) return;
    v.dispatch({
      changes: diff(v.state.doc.toString(), doc),
      annotations: Transaction.addToHistory.of(false),
    });
    applyFoldPaths(v, paths.current);
  }, [value]);

  return (
    <div
      className={`outline-editor${focused ? " focused" : ""}${touch ? " touch" : ""}`}
      style={{ "--editor-min": `${minHeight}px` } as React.CSSProperties}
    >
      <div ref={host} />
      {focused && !touch && (
        <Toolbar
          onTool={(t) =>
            viewRef.current && (t.run(viewRef.current), viewRef.current.focus())
          }
        />
      )}
      {making && (
        <MakePicker
          req={making}
          noteArea={area}
          onPick={(choice) => make(making, choice)}
          onCancel={() => {
            setMaking(null);
            viewRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}

const LAST_AREA = "pos-last-area";
const rememberArea = (id: string) => {
  try {
    localStorage.setItem(LAST_AREA, id);
  } catch {}
};
const lastArea = () => {
  try {
    return localStorage.getItem(LAST_AREA);
  } catch {
    return null;
  }
};

/**
 * The one question "@" asks before making something: which area (people and tasks), or which day (an event
 * whose words don't name one). It floats by the cursor, above it if the keyboard is in the way, and keeps
 * the keyboard up: arrows and Enter on a computer, a tap on a phone.
 */
function MakePicker({
  req,
  noteArea,
  onPick,
  onCancel,
}: {
  req: CreateRequest & { at: { left: number; top: number; bottom: number } };
  noteArea: string | null;
  onPick: (c: { area?: string | null; date?: string }) => void;
  onCancel: () => void;
}) {
  const areas = useAreas();
  const day = req.kind === "event";
  const dateInput = useRef<HTMLInputElement>(null);
  const t = today();
  type Choice = {
    key: string;
    label: string;
    color?: string;
    pick: () => void;
  };
  const choices: Choice[] = day
    ? [
        { key: "today", label: "Today", pick: () => onPick({ date: t }) },
        {
          key: "tomorrow",
          label: "Tomorrow",
          pick: () => onPick({ date: addDays(t, 1) }),
        },
        {
          key: "pick",
          label: "Pick a date",
          pick: () =>
            dateInput.current?.showPicker?.() ?? dateInput.current?.focus(),
        },
      ]
    : areas.areas.map((a) => ({
        key: a.id,
        label: a.name,
        color: areas.color(a.id),
        pick: () => onPick({ area: a.id }),
      }));
  const first = day
    ? 0
    : Math.max(
        0,
        choices.findIndex((c) => c.key === (noteArea ?? lastArea())),
      );
  const [i, setI] = useState(first);
  const pickRef = useRef({ choices, i, onCancel });
  pickRef.current = { choices, i, onCancel };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { choices, i, onCancel } = pickRef.current;
      if (
        ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Tab"].includes(
          e.key,
        )
      ) {
        e.preventDefault();
        e.stopPropagation();
        const back =
          e.key === "ArrowLeft" ||
          e.key === "ArrowUp" ||
          (e.key === "Tab" && e.shiftKey);
        setI((x) => (x + (back ? choices.length - 1 : 1)) % choices.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        choices[i]?.pick();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  // Below the cursor, unless the keyboard (or the screen's end) is in the way.
  const vv = typeof window !== "undefined" ? window.visualViewport : null;
  const floor = vv ? vv.offsetTop + vv.height : window.innerHeight;
  const above = req.at.bottom + 140 > floor;
  const left = Math.max(8, Math.min(req.at.left - 12, window.innerWidth - 300));
  const style: React.CSSProperties = above
    ? { left, bottom: window.innerHeight - req.at.top + 6 }
    : { left, top: req.at.bottom + 6 };
  const noun =
    req.kind === "person" ? "person" : req.kind === "task" ? "task" : "event";
  if (!choices.length)
    return (
      <div
        className="make-picker"
        style={style}
        role="dialog"
        aria-label={`New ${noun}`}
      >
        <p className="make-title">
          Add an area in Settings first, then try again.
        </p>
      </div>
    );
  return (
    <div
      className="make-picker"
      style={style}
      role="dialog"
      aria-label={`New ${noun}`}
    >
      <p className="make-title">
        New {noun}: <b>{req.text}</b>
        <span className="make-ask">{day ? "When is it?" : "Which area?"}</span>
      </p>
      <div
        className="make-chips"
        role="listbox"
        aria-label={day ? "Day" : "Area"}
      >
        {choices.map((c, n) => (
          <button
            key={c.key}
            type="button"
            role="option"
            aria-selected={n === i}
            className={`quick-tag${n === i ? " on" : ""}`}
            style={
              c.color ? ({ "--ev": c.color } as React.CSSProperties) : undefined
            }
            // Keep the cursor (and a phone's keyboard) where it is: choose on press.
            onPointerDown={(e) => {
              e.preventDefault();
              setI(n);
              c.pick();
            }}
            onMouseEnter={() => setI(n)}
            tabIndex={-1}
          >
            {c.color && <i className="quick-dot" />} {c.label}
          </button>
        ))}
        {day && (
          <input
            ref={dateInput}
            type="date"
            className="make-date"
            aria-label="Pick a date"
            min={t}
            onChange={(e) => e.target.value && onPick({ date: e.target.value })}
          />
        )}
      </div>
    </div>
  );
}

/** Outline and formatting buttons under the text, for a mouse or trackpad. Touch uses the line pill instead. */
function Toolbar({ onTool }: { onTool: (t: Tool) => void }) {
  return (
    <div className="md-toolbar" role="toolbar" aria-label="Outline">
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
          {t.icon ? (
            <Icon name={t.icon} size={16} className={t.iconClass} />
          ) : (
            <span className={`tool-${t.text}`}>{t.text}</span>
          )}
        </button>
      ))}
    </div>
  );
}
