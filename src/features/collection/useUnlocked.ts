/** Stub: the collection engine replaces this with the real unlock state. */
export function useUnlocked(): (id: string) => boolean {
  return () => true;
}

/** Stub: what it takes to unlock an item, or null when it's already yours. */
export function useLockHint(): (id: string) => string | null {
  return () => null;
}
