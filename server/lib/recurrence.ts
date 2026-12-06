import { addDays, addMonths, weekday } from './dates.js';

/**
 * Rules: daily | weekdays | weekly | weekly:1,4 (0 = Sun) | monthly | yearly | every:N:days | every:N:weeks
 */
export function isValidRule(rule: string): boolean {
  return /^(daily|weekdays|weekly|monthly|yearly|weekly:[0-6](,[0-6])*|every:\d{1,3}:(days|weeks))$/.test(rule);
}

/** The next date a rule lands on after d. */
export function advance(rule: string, d: string): string {
  if (rule === 'yearly') return addMonths(d, 12);
  if (rule === 'daily') return addDays(d, 1);
  if (rule === 'weekly') return addDays(d, 7);
  if (rule === 'monthly') return addMonths(d, 1);
  if (rule === 'weekdays') {
    let n = addDays(d, 1);
    while (weekday(n) === 0 || weekday(n) === 6) n = addDays(n, 1);
    return n;
  }
  if (rule.startsWith('weekly:')) {
    const days = new Set(rule.slice(7).split(',').map(Number));
    let n = addDays(d, 1);
    for (let i = 0; i < 7 && !days.has(weekday(n)); i++) n = addDays(n, 1);
    return n;
  }
  const m = rule.match(/^every:(\d+):(days|weeks)$/);
  if (m) return addDays(d, Number(m[1]) * (m[2] === 'weeks' ? 7 : 1));
  return addDays(d, 1);
}

/** Next date after finishing a recurring item: never in the past, so it doesn't land straight in Review. */
export function nextOccurrence(rule: string, due: string | null, today: string): string {
  let n = advance(rule, due ?? today);
  for (let i = 0; n <= today && i < 1000; i++) n = advance(rule, n);
  return n;
}

export function describeRule(rule: string | null): string {
  if (!rule) return '';
  if (rule === 'daily') return 'Every day';
  if (rule === 'weekdays') return 'Weekdays';
  if (rule === 'weekly') return 'Every week';
  if (rule === 'monthly') return 'Every month';
  if (rule === 'yearly') return 'Every year';
  if (rule.startsWith('weekly:')) {
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return rule.slice(7).split(',').map((d) => names[Number(d)]).join(', ');
  }
  const m = rule.match(/^every:(\d+):(days|weeks)$/);
  if (m) return `Every ${m[1]} ${m[2]}`;
  return rule;
}
