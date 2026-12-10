/** How often a rule comes back, most often first, and how to say it. */
export function rhythm(rule: string): { order: number; label: string } {
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  if (rule === 'daily') return { order: 0, label: 'Every day' };
  if (rule === 'weekdays') return { order: 1, label: 'Weekdays' };
  const n = rule.match(/^every:(\d+):(days|weeks)$/);
  if (n && n[2] === 'days') return { order: 2 + Number(n[1]) / 1000, label: `Every ${n[1]} days` };
  if (rule.startsWith('weekly:')) {
    const days = rule.slice(7).split(',').map(Number);
    const label = days.length === 1 ? `Every ${names[days[0]]}` : days.map((d) => names[d].slice(0, 3)).join(', ');
    return { order: 3 - days.length / 10, label };
  }
  if (rule === 'weekly') return { order: 3, label: 'Every week' };
  if (n) return { order: 3 + Number(n[1]) / 100, label: `Every ${n[1]} weeks` };
  if (rule === 'monthly') return { order: 5, label: 'Every month' };
  if (rule === 'yearly') return { order: 6, label: 'Every year' };
  return { order: 7, label: rule };
}

