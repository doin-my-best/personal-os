import { Suspense, lazy } from 'react';

/*
 * The note editor is the heaviest part of the app (a full text editor), so it loads on its own, a moment after
 * the first screen draws, instead of holding up the app's first paint. Until then a quiet space of the same
 * height keeps the page from jumping.
 */
const load = () => import('./OutlineEditor');
const Editor = lazy(() => load().then((m) => ({ default: m.NoteEditor })));

type Props = Parameters<(typeof import('./OutlineEditor'))['NoteEditor']>[0];

/** Fetch the editor in the background, so it's ready by the time anyone taps into a note. */
export const preloadEditor = () => void load().catch(() => {});

export function NoteEditor(props: Props) {
  return (
    <Suspense fallback={<div className="note-editor-loading" style={{ minHeight: props.minHeight ?? 60 }} />}>
      <Editor {...props} />
    </Suspense>
  );
}
