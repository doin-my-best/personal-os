import type { IconName } from '../components/Icon';
import { useSettings } from '../settings';

/*
 * The optional features. Today, Tasks, Calendar, Notes, and Catch up are the app and always on; these you can turn
 * off, and off means gone everywhere: their Today tiles, their place in the menus, and their page. Each one has a
 * page in Settings that says what it is, switches it on or off, and lists what you get.
 */

export type FeatureId = 'people' | 'habits' | 'groceries' | 'hobbies' | 'weather' | 'recap' | 'collection' | 'breather' | 'daybreak' | 'startdates';

export type Feature = {
  id: FeatureId;
  name: string;
  icon: IconName;
  /** Where its own page lives. */
  route: string;
  /** A few words for the list. */
  short: string;
  /** One warm sentence: what it's for. */
  blurb: string;
  /** What you get, a short line each. */
  perks: { icon: IconName; text: string }[];
  /** Its tiles on Today, if any. */
  tiles: string[];
};

export const FEATURES: Feature[] = [
  {
    id: 'daybreak',
    short: 'A two-minute morning plan',
    name: 'Daybreak',
    icon: 'sun',
    route: '/daybreak',
    blurb: 'A short, gentle start to the day: look back at what you got done, catch up, see the shape of today, and pick what matters most.',
    perks: [
      { icon: 'trophy', text: 'Yesterday’s wins, first thing' },
      { icon: 'review', text: 'Catch up on anything that slipped' },
      { icon: 'calendar', text: 'Today’s events and free time' },
      { icon: 'star', text: 'Up to three picks, starred on Today' },
    ],
    tiles: [],
  },
  {
    id: 'people',
    short: 'Folks you know, birthdays, keeping in touch',
    name: 'People',
    icon: 'people',
    route: '/people',
    blurb: 'The folks you work with and care about, with the little details that help you show up for them.',
    perks: [
      { icon: 'heart', text: 'Gentle nudges to keep in touch' },
      { icon: 'cake', text: 'Birthdays on Today and the calendar' },
      { icon: 'hash', text: 'Mention people in notes and events' },
      { icon: 'book', text: 'A Rolodex by last name' },
    ],
    tiles: ['keepintouch', 'people'],
  },
  {
    id: 'habits',
    short: 'Small daily things, checked off on Today',
    name: 'Habits',
    icon: 'leaf',
    route: '/habits',
    blurb: 'Small things you want to do most days, checked off right from Today.',
    perks: [
      { icon: 'check', text: 'One tap to check off on Today' },
      { icon: 'calendar', text: 'Pick which days each one counts' },
      { icon: 'flame', text: 'Streaks that forgive a missed day' },
      { icon: 'chart', text: 'A history for each habit' },
    ],
    tiles: ['habits'],
  },
  {
    id: 'groceries',
    short: 'One running list for the store',
    name: 'Groceries',
    icon: 'cart',
    route: '/groceries',
    blurb: 'One running list for the store, sorted by aisle, quick to add to from anywhere.',
    perks: [
      { icon: 'plus', text: 'Add from the + button or a shortcut' },
      { icon: 'list', text: 'Grouped the way you shop' },
      { icon: 'check', text: 'Check off as you go, clear when you’re done' },
    ],
    tiles: [],
  },
  {
    id: 'hobbies',
    short: 'What to watch, read, listen to, and play',
    name: 'Hobbies',
    icon: 'hobbies',
    route: '/hobbies',
    blurb: 'Lists for the fun stuff: what to watch, read, listen to, and play next.',
    perks: [
      { icon: 'tv', text: 'Watch, Read, Listen, and Play lists' },
      { icon: 'star', text: 'Pick what’s up next' },
      { icon: 'plus', text: 'Make your own lists' },
    ],
    tiles: ['hobbies'],
  },
  {
    id: 'weather',
    short: 'Now, later today, and the week',
    name: 'Weather',
    icon: 'cloudSun',
    route: '/weather',
    blurb: 'Today’s weather at a glance, and the week ahead when you want it.',
    perks: [
      { icon: 'sun', text: 'Now, later today, and the week' },
      { icon: 'pin', text: 'For your town' },
      { icon: 'cloudRain', text: 'Unlocks a rainy-day look when it rains' },
    ],
    tiles: ['weather'],
  },
  {
    id: 'recap',
    short: 'Your week, wrapped',
    name: 'Weekly recap',
    icon: 'sparkle',
    route: '/recap',
    blurb: 'Your week, wrapped: what you got done, where your time went, and what to be proud of.',
    perks: [
      { icon: 'chart', text: 'Week, month, and year-to-date counts' },
      { icon: 'folder', text: 'Your top areas' },
      { icon: 'bell', text: 'Ready on the day and time you pick' },
    ],
    tiles: ['recap'],
  },
  {
    id: 'collection',
    short: 'Looks you unlock by using the app',
    name: 'Collection',
    icon: 'trophy',
    route: '/collection',
    blurb: 'Looks you unlock just by using the app: line styles, dots, figures, and themes.',
    perks: [
      { icon: 'sparkle', text: 'Day line styles and figures' },
      { icon: 'palette', text: 'Themes and accent colors' },
      { icon: 'gift', text: 'A few surprises' },
    ],
    tiles: [],
  },
  {
    id: 'breather',
    short: 'Fidgets and tiny puzzles',
    name: 'Breather',
    icon: 'smile',
    route: '/breather',
    blurb: 'Fidgets and tiny puzzles for a minute away from the list.',
    perks: [
      { icon: 'smile', text: 'Fidget toys to fiddle with' },
      { icon: 'target', text: 'Tiny puzzles, a minute each' },
    ],
    tiles: [],
  },
  {
    id: 'startdates',
    short: 'Start early on things with a deadline',
    name: 'Start dates',
    icon: 'calendar',
    // No page of its own; it lives in each task. Its card opens its Settings page.
    route: '/settings/features/startdates',
    blurb: 'Give a task a start date as well as a due date, and it shows on Today each day in between, so big things get worked on before the deadline.',
    perks: [
      { icon: 'calendar', text: 'A Start box beside Due, off until you switch it on' },
      { icon: 'sun', text: 'On Today every day until it’s due' },
      { icon: 'clock', text: 'A gentle “3 days left” instead of a surprise' },
    ],
    tiles: [],
  },
];

export const featureById = (id: string) => FEATURES.find((f) => f.id === id);

/** Which features are on. Anything not switched off is on. */
export function useFeatures() {
  const { data } = useSettings();
  const off = data?.features ?? {};
  const on = (id: FeatureId) => off[id] !== false;
  return { on, settings: data };
}

/** The feature a Today tile belongs to, if it belongs to one. */
export const featureOfTile = (tile: string) => FEATURES.find((f) => f.tiles.includes(tile))?.id;
