/** The places that can sit in the tab bar after Today (kept free of imports so the server can share it). */
export const TAB_IDS = ['tasks', 'calendar', 'notes', 'habits', 'people', 'hobbies', 'groceries'] as const;
export type TabId = (typeof TAB_IDS)[number];
