export function timeDistance(date: Date, now: Date = new Date()): string {
  const diffSeconds = Math.round((date.getTime() - now.getTime()) / 1000);

  const divisions: Array<{ amount: number; name: Intl.RelativeTimeFormatUnit }> = [
    { amount: 60, name: 'seconds' },
    { amount: 60, name: 'minutes' },
    { amount: 24, name: 'hours' },
    { amount: 30, name: 'days' },
    { amount: 12, name: 'months' },
  ];
  const format = (value: number, unit: Intl.RelativeTimeFormatUnit) =>
    new Intl.RelativeTimeFormat('en', { numeric: 'always' })
      .format(value, unit)
      .replace(/^in\s+/, '')
      .replace(/\s+ago$/, '');

  let duration = diffSeconds;
  for (const division of divisions) {
    if (Math.abs(duration) < division.amount) return format(duration, division.name);
    duration = Math.round(duration / division.amount);
  }
  return format(duration, 'years');
}
