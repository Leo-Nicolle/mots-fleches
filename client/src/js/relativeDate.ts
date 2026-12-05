/**
 * Short date for list cards: "aujourd’hui", "hier", else "28 août"
 * (with the year when it is not the current one).
 */
export function relativeDay(
  timestamp: number,
  locale: string,
  words: { today: string; yesterday: string },
  now: Date = new Date()
): string {
  const date = new Date(timestamp);
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(date)) / 86_400_000);
  if (days === 0) return words.today;
  if (days === 1) return words.yesterday;
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" };
  if (date.getFullYear() !== now.getFullYear()) opts.year = "numeric";
  return new Intl.DateTimeFormat(locale, opts).format(date);
}
