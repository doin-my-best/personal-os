import { type AreaInfo, useApi } from './api';
import { ICON_CHOICES, type IconName } from './components/Icon';

const validIcon = (n: string | undefined): n is IconName => !!n && (ICON_CHOICES as string[]).includes(n);

/** The user's areas, in order, with lookups. Cached with everything else and refreshed after any change. */
export function useAreas() {
  const { data, isLoading } = useApi<AreaInfo[]>('/api/areas');
  const list = data ?? [];
  const byId = new Map(list.map((a) => [a.id, a]));
  return {
    areas: list,
    isLoading,
    get: (id: string | null | undefined) => (id ? byId.get(id) : undefined),
    name: (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? id) : ''),
    icon: (id: string | null | undefined): IconName => {
      const n = id ? byId.get(id)?.icon : undefined;
      return validIcon(n) ? n : 'folder';
    },
    color: (id: string | null | undefined) => (id ? byId.get(id)?.color : undefined) ?? 'var(--muted)',
    numbered: (id: string | null | undefined) => !!(id && byId.get(id)?.numbered),
  };
}

/** Colors offered for areas. */
export const AREA_COLORS = ['#3E5FCB', '#7A4FB5', '#D9822B', '#C2417A', '#1F8A70', '#2B8AC2', '#C0392B', '#B8860B', '#5B8A3C', '#6B7280'];
