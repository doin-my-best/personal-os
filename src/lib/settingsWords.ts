/* Extra words for Settings search; see settingsDocs in pages/Settings. No React here, so tests can read it. */

/**
 * Options inside pages that aren't simple switches, with the words people might type for them. Each points at a
 * tile (by its id in GROUPS) and a spot on that page to land on.
 */
export const OPTION_WORDS: { tile: string; title: string; hash?: string; words: string }[] = [
  { tile: 'theme', title: 'Light or dark mode', hash: 'colors', words: 'dark light night mode accent color colour match device' },
  { tile: 'theme', title: 'Themes', hash: 'themes', words: 'theme look palette paper supporter pack' },
  { tile: 'fonts', title: 'Fonts', hash: 'fonts', words: 'font typeface heading body text type' },
  { tile: 'line', title: 'Day line style', hash: 'dots', words: 'timeline progress dot figure walking line' },
  { tile: 'intro', title: 'Opening animation', hash: 'intro', words: 'logo intro splash launch' },
  { tile: 'icon', title: 'App icon', hash: 'icons', words: 'home screen icon' },
  { tile: 'dates', title: 'Date format', hash: 'date-format', words: 'date format day month year iso' },
  { tile: 'dates', title: '12 or 24 hour clock', hash: 'clock', words: 'clock time 24 hour 12 hour military am pm' },
  { tile: 'dates', title: 'Time zone', hash: 'time-zone', words: 'timezone zone travel' },
  { tile: 'tabs', title: 'Tab bar', hash: 'tabs', words: 'tabs bottom bar navigation phone' },
  { tile: 'today', title: 'What shows on Today', hash: 'modules', words: 'today modules widgets sections order layout' },
  { tile: 'today', title: 'When your day starts and ends', hash: 'your-day', words: 'day start end wake bedtime hours' },
  { tile: 'today', title: 'Daily note template', hash: 'template', words: 'daily note template journal' },
  { tile: 'notifications', title: 'Reminders', hash: 'reminders', words: 'reminder alert event heads up before' },
  { tile: 'notifications', title: 'Quiet hours', hash: 'nudges', words: 'quiet hours do not disturb dnd silence night' },
  { tile: 'notifications', title: 'Daybreak nudge', hash: 'nudges', words: 'daybreak morning nudge' },
  { tile: 'notifications', title: 'Push notifications on this device', hash: 'push', words: 'push notifications allow enable' },
  { tile: 'recap', title: 'Recap day and time', hash: 'recap-when', words: 'recap week review day time weekly' },
  { tile: 'tasks', title: 'Start dates', hash: 'task-parts', words: 'start date started' },
  { tile: 'tasks', title: 'Sub-tasks', hash: 'task-parts', words: 'subtasks sub tasks steps children' },
  { tile: 'tasks', title: 'Priority', hash: 'task-parts', words: 'priority important flag' },
  { tile: 'tasks', title: 'Repeat', hash: 'task-parts', words: 'repeat recurring recurrence every' },
  { tile: 'tasks', title: 'Where new tasks land', hash: 'new-tasks', words: 'new tasks default date today' },
  { tile: 'tasks', title: 'A full day', hash: 'full-day', words: 'full day too many overload move tomorrow' },
  { tile: 'tasks', title: 'Statuses', hash: 'statuses', words: 'status statuses waiting pending complete labels stage' },
  { tile: 'areas', title: 'Areas', words: 'area areas label color category work home tag' },
  { tile: 'weather', title: 'Weather location', hash: 'location', words: 'location town city zip' },
  { tile: 'weather', title: 'Weather units', hash: 'units', words: 'units fahrenheit celsius mph kmh temperature' },
  { tile: 'calendars', title: 'Connect a calendar', hash: 'calendars', words: 'google icloud ical outlook connect sync calendar' },
  { tile: 'backup', title: 'GitHub backup', hash: 'backup', words: 'backup github markdown vault obsidian' },
  { tile: 'export', title: 'Export and backups', words: 'export download backup json zip import restore email backup' },
  { tile: 'signin', title: 'Email', hash: 'email', words: 'email address sign in code' },
  { tile: 'signin', title: 'Passkeys', hash: 'passkeys', words: 'passkey face id touch id password login' },
  { tile: 'signin', title: 'Sign out', hash: 'sign-out', words: 'sign out log out logout' },
  { tile: 'signin', title: 'Delete account', hash: 'delete-account', words: 'delete account remove close' },
  { tile: 'devices', title: 'Devices', words: 'devices sessions signed in phones computers sign out' },
  { tile: 'fresh', title: 'Start fresh', words: 'reset clear erase wipe start over' },
  { tile: 'shortcut', title: 'iPhone Shortcut', words: 'shortcut siri action button share sheet capture' },
];

