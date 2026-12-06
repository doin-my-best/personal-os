/**
 * Outline text: the editor's working form. One bullet per line; leading tabs give the depth;
 * a line starting with "[ ] " is a to-do and "[x] " is done. Notes are stored as markdown
 * nested lists ("\t- text"), so the markdown copy stays readable anywhere.
 */

export const TAB = '\t';

export const depthOf = (line: string) => {
  let d = 0;
  while (line[d] === TAB) d++;
  return d;
};

const LIST = /^([ \t]*)(?:[-*+]|\d+[.)])(?:[ \t]+|$)(.*)$/;
const HEADING = /^(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/;

/** Each line at most one level deeper than the line above it, so the outline is always a valid tree. */
function clamp(lines: { depth: number; text: string }[]) {
  let prev = -1;
  for (const l of lines) {
    l.depth = Math.max(0, Math.min(l.depth, prev + 1));
    prev = l.depth;
  }
  return lines;
}

/** Markdown (lists, headings, paragraphs) → outline text. Headings become bold bullets with what follows nested under them. */
export function fromMarkdown(md: string): string {
  const src = md.replace(/\r\n?/g, '\n').split('\n');
  // Spaces per level: the smallest space indent used by a list item (2 by default). A tab is one level.
  const spaceIndents = src.map((l) => LIST.exec(l)?.[1] ?? '').filter((w) => w && !w.includes('\t')).map((w) => w.length);
  const unit = Math.max(2, Math.min(4, ...(spaceIndents.length ? spaceIndents : [2])));
  const width = (ws: string) => [...ws].reduce((n, c) => n + (c === '\t' ? unit : 1), 0);

  const out: { depth: number; text: string }[] = [];
  const open: number[] = []; // levels of the headings we're under
  for (const raw of src) {
    if (!raw.trim()) continue;
    const h = HEADING.exec(raw);
    if (h) {
      const level = h[1].length;
      while (open.length && open[open.length - 1] >= level) open.pop();
      const title = h[2].trim();
      out.push({ depth: open.length, text: /^\*\*.*\*\*$/.test(title) ? title : `**${title}**` });
      open.push(level);
      continue;
    }
    const base = open.length;
    const m = LIST.exec(raw);
    if (m) out.push({ depth: base + Math.round(width(m[1]) / unit), text: m[2].replace(/[ \t]+$/, '') });
    else out.push({ depth: base + Math.round(width(raw.match(/^[ \t]*/)![0]) / unit), text: raw.trim() });
  }
  return clamp(out)
    .map((l) => TAB.repeat(l.depth) + l.text)
    .join('\n');
}

/**
 * Outline text → markdown nested list (tabs for depth). An empty outline is an empty note. Empty
 * bullets left at the very end are dropped, so a stray Enter never saves a phantom bullet.
 */
export function toMarkdown(outline: string): string {
  if (!outline.trim()) return '';
  const lines = outline.split('\n');
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return `${lines
    .map((l) => {
      const d = depthOf(l);
      return `${TAB.repeat(d)}- ${l.slice(d)}`.replace(/[ \t]+$/, '');
    })
    .join('\n')}\n`;
}

/* ---------- Branch operations on an array of lines; each returns the new lines and where the moved line ended up ---------- */

/** The last line of the branch that starts at i (the line itself if it has no children). */
export function branchEnd(lines: string[], i: number) {
  const d = depthOf(lines[i]);
  let j = i;
  while (j + 1 < lines.length && depthOf(lines[j + 1]) > d) j++;
  return j;
}

const shift = (line: string, by: number) => (by > 0 ? TAB.repeat(by) + line : line.slice(Math.min(-by, depthOf(line))));

/** Indent a branch under the bullet above it. Not possible for a first child. */
export function indentBranch(lines: string[], i: number): { lines: string[]; at: number } | null {
  if (i === 0 || depthOf(lines[i - 1]) < depthOf(lines[i])) return null;
  const e = branchEnd(lines, i);
  const next = [...lines];
  for (let k = i; k <= e; k++) next[k] = shift(next[k], 1);
  return { lines: next, at: i };
}

/** Outdent a branch: it becomes the next sibling of its parent, after the parent's other children (as in Workflowy). */
export function outdentBranch(lines: string[], i: number): { lines: string[]; at: number } | null {
  const d = depthOf(lines[i]);
  if (d === 0) return null;
  let p = i - 1;
  while (p >= 0 && depthOf(lines[p]) >= d) p--;
  if (p < 0) return null;
  const e = branchEnd(lines, i);
  const parentEnd = branchEnd(lines, p);
  const block = lines.slice(i, e + 1).map((l) => shift(l, -1));
  const rest = [...lines.slice(0, i), ...lines.slice(e + 1)];
  const insertAt = parentEnd - (e - i + 1) + 1;
  return { lines: [...rest.slice(0, insertAt), ...block, ...rest.slice(insertAt)], at: insertAt };
}

/** Swap a branch with the sibling branch above it. */
export function moveBranchUp(lines: string[], i: number): { lines: string[]; at: number } | null {
  const d = depthOf(lines[i]);
  let p = i - 1;
  while (p >= 0 && depthOf(lines[p]) > d) p--;
  if (p < 0 || depthOf(lines[p]) !== d) return null;
  const e = branchEnd(lines, i);
  return { lines: [...lines.slice(0, p), ...lines.slice(i, e + 1), ...lines.slice(p, i), ...lines.slice(e + 1)], at: p };
}

/** Swap a branch with the sibling branch below it. */
export function moveBranchDown(lines: string[], i: number): { lines: string[]; at: number } | null {
  const e = branchEnd(lines, i);
  const n = e + 1;
  if (n >= lines.length || depthOf(lines[n]) !== depthOf(lines[i])) return null;
  const ne = branchEnd(lines, n);
  return { lines: [...lines.slice(0, i), ...lines.slice(n, ne + 1), ...lines.slice(i, e + 1), ...lines.slice(ne + 1)], at: i + (ne - n + 1) };
}

/** Sections of a daily note: markdown headings, or top-level bullets written all in bold. */
export function sectionsOf(md: string): string[] {
  const out: string[] = [];
  for (const l of md.split('\n')) {
    const h = HEADING.exec(l);
    if (h) {
      out.push(h[2].replace(/^\*\*(.*)\*\*$/, '$1').trim());
      continue;
    }
    const b = /^[-*+][ \t]+\*\*(.+?)\*\*[ \t]*$/.exec(l);
    if (b) out.push(b[1].trim());
  }
  return out;
}
