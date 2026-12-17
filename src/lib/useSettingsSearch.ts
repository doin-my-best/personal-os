import { useEffect, useState } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { type FeatureId, useFeatures } from '../features/registry';
import { type SettingDoc, searchSettings } from './settingsSearch';

/**
 * Settings search for the app's search and the field on Settings. The index comes from the Settings page's own
 * data, loaded the first time someone searches, so it doesn't weigh down the rest of the app.
 */
let cache: SettingDoc[] | null = null;
let loading: Promise<SettingDoc[]> | null = null;
const load = () => (loading ??= import('../pages/Settings').then((m) => (cache = m.settingsDocs())));

export function useSettingsSearch(q: string, limit = 6): SettingDoc[] {
  const { on, settings } = useFeatures();
  const [docs, setDocs] = useState<SettingDoc[] | null>(cache);
  useEffect(() => {
    if (docs || !q.trim()) return;
    let live = true;
    void load().then((d) => live && setDocs(d));
    return () => {
      live = false;
    };
  }, [q, docs]);
  if (!docs || !q.trim()) return [];
  return searchSettings(docs, q, { on: (f) => on(f as FeatureId), isOwner: !!settings?.isOwner }, limit);
}

/** Goes to a setting: its page, scrolled to the spot when there is one, or runs it if it's an action. */
export function openSetting(d: SettingDoc, nav: NavigateFunction) {
  if (d.action) return void import('../pages/Settings').then((m) => m.runSettingsAction(d.action!));
  if (d.to) nav(`${d.to}${d.hash ? `${d.to.includes('#') ? '' : '#'}${d.hash}` : ''}`);
}
